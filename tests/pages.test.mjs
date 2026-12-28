import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import { kit } from "../src/builder.ts";
import { binding, validateManifest } from "../src/discovery.ts";
import { buildPages } from "../scripts/pages.mjs";

const origin = "https://rockaneroll.github.io";
const home = origin + "/zerocut/",
	shop = home + "merchant/";
const target = shop + "shop_oak_pine";
async function pair(t) {
	const tmp = await mkdtemp(join(tmpdir(), "pages-"));
	t.after(() => rm(tmp, { recursive: true, force: true }));
	const output = join(tmp, "pair");
	const folders = await buildPages(output);
	assert.equal(folders.checkout, output);
	assert.equal(folders.merchant, join(output, "merchant"));
	await assert.rejects(buildPages(output));
	return folders;
}
test("Pages binds exactly one site path and emits two complete static policies", async (t) => {
	const { checkout, merchant } = await pair(t);
	for (const folder of [checkout, merchant]) {
		const html = await readFile(join(folder, "index.html"), "utf8");
		assert.match(
			html,
			/<meta http-equiv="Content-Security-Policy" content="default-src 'none';/,
		);
		assert.match(html, /<body hidden>/);
		assert.match(html, /<meta name="referrer" content="no-referrer">/);
		assert.ok(
			html.indexOf("Content-Security-Policy") <
				html.search(/<(link|script|img)\b/),
		);
		assert.doesNotMatch(
			html,
			/unsafe-|frame-ancestors|127\.0\.0\.1|localhost|\{\{/,
		);
		assert.ok(!(await readdir(folder)).includes("_headers"));
		const manifest = validateManifest(
			JSON.parse(await readFile(join(folder, "agent-manifest.json"))),
		);
		assert.ok(manifest.llm_router.byok_router);
		if (folder === merchant) continue;
		const links = JSON.parse(await readFile(join(folder, "links.json")));
		assert.equal(binding(manifest, links).merchant, target);
		for (const merchant of [
			"",
			origin + "/shop_oak_pine",
			shop + "shop_other",
			home + "shop_oak_pine",
			shop + "../merchant/shop_oak_pine",
			origin + "/other/shop_oak_pine",
			home + "another/shop_oak_pine",
			home + "merchant/private/shop_oak_pine",
			shop + "%73hop_oak_pine",
			target + "?",
			target + "#ok",
			"https://other.example/shop_oak_pine",
		]) {
			assert.throws(() =>
				binding(manifest, { version: 1, networks: { dowhat: { merchant } } }),
			);
		}
	}
});
const types = {
	html: "text/html",
	json: "application/json",
	css: "text/css",
	js: "text/javascript",
	svg: "image/svg+xml",
};
async function browser(t, width) {
	// Teardown runs in registration order. Stop the browser before removing routed files.
	const b = await chromium.launch();
	t.after(() => b.close());
	const { checkout, merchant } = await pair(t);
	const p = await b.newPage({
		viewport: { width, height: 844 },
		reducedMotion: "reduce",
	});
	p.setDefaultTimeout(4500);
	const errors = [],
		visits = [];
	p.on("console", (m) => {
		if (m.type() === "error") errors.push(m.text());
	});
	p.on("pageerror", (e) => errors.push(e.message));
	p.on("response", (r) => {
		if (!r.ok()) errors.push(r.url());
	});
	let changed;
	await p.context().route("**/*", async (r) => {
		const url = r.request().url(),
			prefix = url.startsWith(shop) ? shop : home;
		if (!url.startsWith(prefix)) {
			errors.push("unexpected destination");
			return r.abort();
		}
		const name = url.slice(prefix.length).split("?")[0] || "index.html";
		if (
			prefix === shop &&
			r.request().resourceType() === "fetch" &&
			p.url().split(/[?#]/)[0] === home
		) {
			visits.push(url.slice(prefix.length));
			for (const key of ["authorization", "cookie", "referer", "x-api-key"])
				assert.ok(!(await r.request().allHeaders())[key]);
		}
		const body =
			(prefix === shop && changed?.[name]) ||
			(await readFile(join(prefix === home ? checkout : merchant, name)));
		await r.fulfill({
			body,
			contentType: types[name.split(".").at(-1)],
			headers: { "access-control-allow-origin": "*" },
		});
	});
	return {
		p,
		errors,
		visits,
		replace: (terms) => {
			changed =
				terms === "missing"
					? { "pricing.json": "null" }
					: terms &&
						kit({
							name: "Oak & Pine",
							category: "service",
							price: "13.75",
							cancellation: "free",
							...terms,
						});
		},
	};
}
for (const width of [390, 768, 1280])
	test(
		"Pages checkout, bidirectional navigation, decline and recovery at " +
			width,
		async (t) => {
			const { p, errors, visits, replace } = await browser(t, width);
			await p.goto(home);
			await p.click("#run");
			await p.waitForSelector("#receipt:enabled");
			assert.ok(await p.isVisible("#stamp"));
			assert.equal(
				await p
					.locator("#studioLink")
					.evaluate((a) => a.getClientRects().length),
				1,
			);
			await p.click("#studioLink");
			assert.equal(p.url(), shop);
			await p.waitForSelector("#checkout:visible");
			assert.ok(await p.isVisible("#checkout"));
			assert.ok(
				await p.evaluate(
					() => document.documentElement.scrollWidth <= innerWidth,
				),
			);
			await p.click("#checkout");
			assert.equal(p.url(), home + "?merchant=shop_oak_pine");
			await p.waitForSelector("#builder:visible");
			assert.equal(await p.inputValue("#peerURL"), target);
			assert.ok(!(await p.isEditable("#peerURL")));
			await p.click("#demoTab");
			await p.click("#builderTab");
			await p.click("#approved");
			for (const url of [
				home + "shop_oak_pine",
				origin + "/shop_oak_pine",
				target + "#wrong",
				"https://other.example/shop_oak_pine",
			]) {
				await p.fill("#peerURL", url);
				await p.click("#connect");
				await p.waitForSelector("#peerError:visible");
			}
			assert.deepEqual(visits, []);
			await p.fill("#peerURL", target);
			for (const terms of [{ price: "14.00" }, { cancellation: "none" }]) {
				replace(terms);
				await p.click("#connect");
				await p.waitForSelector("#connect:enabled");
				assert.match(await p.innerText("#peerError"), /changed|terms/i);
				assert.ok(await p.isDisabled("#receipt"));
				assert.ok(!(await p.isVisible("#selected")));
			}
			replace();
			await p.click("#connect");
			await p.waitForSelector("#selected:visible");
			await p.click("#run");
			await p.waitForSelector("#receipt:enabled");
			assert.deepEqual(
				visits,
				Array(5)
					.fill([
						"agent-manifest.json",
						"shop_oak_pine.network.json",
						"pricing.json",
					])
					.flat(),
			);
			assert.match(await p.innerText("#direct"), /\$51\.75/);
			assert.ok(
				await p.evaluate(
					() => document.documentElement.scrollWidth <= innerWidth,
				),
			);
			assert.deepEqual(errors, []);
		},
	);
test("studio reads verified terms locally and returns a grounded tool result only with opt-in", async (t) => {
	const { p, errors } = await browser(t, 390);
	await p.goto(shop);
	await p.click("#askStudio");
	await p.fill("#question", "What does it cost?");
	await p.click("#answer");
	await p.waitForSelector("#answer:enabled");
	await p.waitForSelector("#terms:visible");
	assert.match(await p.innerText("#terms"), /13\.75/);
	const requests = [];
	await p.route("https://api.openai.com/v1/chat/completions", (r) => {
		const req = r.request().postDataJSON();
		requests.push(req);
		const message =
			requests.length === 1
				? {
						tool_calls: [
							{
								id: "read_1",
								type: "function",
								function: { name: "read_quote", arguments: "{}" },
							},
						],
					}
				: { content: "Free cancellation." };
		return r.fulfill({ json: { choices: [{ message }] } });
	});
	await p.fill("#studioKey", crypto.randomUUID());
	await p.click("#useKey");
	await p.fill("#question", "Can I cancel?");
	await p.click("#answer");
	await p.waitForSelector("#terms:text('Free cancellation.')");
	assert.equal(requests.length, 2);
	assert.match(requests[1].messages.at(-1).content, /1375/);
	assert.equal(await p.inputValue("#studioKey"), "");
	assert.deepEqual(errors, []);
});
test("Pages never exposes interactive content in a frame or answers unsolicited messages", async (t) => {
	const { p, errors } = await browser(t, 768);
	await p.goto(home);
	const answers = await p.evaluate(async () => {
		const replies = [];
		window.addEventListener("message", (e) => {
			if (e.data.result) replies.push(e.data.id);
		});
		const data = { name: "zerocut_night_out", input: {}, id: "guess" };
		window.postMessage(data, location.origin);
		window.dispatchEvent(
			new MessageEvent("message", {
				source: window,
				origin: location.origin,
				data,
			}),
		);
		await new Promise((resolve) => setTimeout(resolve, 300));
		return replies;
	});
	assert.deepEqual(answers, []);
	await p.route(origin + "/sibling/", (r) =>
		r.fulfill({
			contentType: "text/html",
			body:
				'<iframe src="' +
				home +
				'"></iframe><iframe src="' +
				shop +
				'"></iframe>',
		}),
	);
	await p.goto(origin + "/sibling/");
	assert.equal(p.frames().length, 3);
	for (const frame of p.frames().slice(1))
		assert.equal(await frame.locator("body").isVisible(), false);
	assert.deepEqual(errors, []);
});
test("only the approved studio opener can use the checkout's one-time request ID", async (t) => {
	const { p, errors } = await browser(t, 768);
	await p.goto(shop);
	const messages = await p.evaluate(async (home) => {
		const replies = [];
		let child;
		await new Promise((resolve, reject) => {
			const timeout = setTimeout(() => reject(Error("No reply")), 3500);
			window.onmessage = (e) => {
				if (e.origin !== location.origin || e.source !== child) return;
				if (e.data.challenge) {
					const call = { id: e.data.challenge, input: {}, name: e.data.name };
					child.postMessage({ ...call, id: "wrong" }, location.origin);
					child.postMessage(call, location.origin);
				} else if (e.data.result) {
					replies.push([e.data.id === "wrong", e.data.result.verified]);
					child.postMessage(
						{ id: e.data.id, input: {}, name: "zerocut_night_out" },
						location.origin,
					);
					clearTimeout(timeout);
					setTimeout(resolve, 300);
				}
			};
			child = window.open(home);
		});
		child.close();
		return replies;
	}, home);
	assert.deepEqual(messages, [[false, true]]);
	assert.deepEqual(errors, []);
});
test("studio refuses ungrounded text and verifies its own listing before any provider call", async (t) => {
	const { p, replace } = await browser(t, 768);
	await p.goto(shop);
	await p.click("#askStudio");
	let requests = 0;
	await p.route("https://api.openai.com/v1/chat/completions", (r) => {
		requests++;
		return r.fulfill({
			json: { choices: [{ message: { content: "The price is $999." } }] },
		});
	});
	await p.fill("#studioKey", crypto.randomUUID());
	await p.click("#useKey");
	await p.fill("#question", "What is the price?");
	await p.click("#answer");
	await p.waitForSelector("#answer:enabled");
	assert.doesNotMatch(await p.innerText("#terms"), /999/);
	assert.equal(requests, 1);
	replace({ price: "17.50" });
	await p.click("#answer");
	await p.waitForSelector("#answer:enabled");
	assert.match(await p.innerText("#terms"), /unavailable/);
	assert.equal(requests, 1);
});
test("a studio model cannot replace verified financial terms after a read", async (t) => {
	const { p } = await browser(t, 390);
	await p.goto(shop);
	await p.click("#askStudio");
	let n = 0;
	await p.route("https://api.openai.com/v1/chat/completions", (r) =>
		r.fulfill({
			json: {
				choices: [
					{
						message:
							++n === 1
								? {
										tool_calls: [
											{
												id: "r",
												type: "function",
												function: { name: "read_quote", arguments: "{}" },
											},
										],
									}
								: { content: "$999. No refunds." },
					},
				],
			},
		}),
	);
	await p.fill("#studioKey", crypto.randomUUID());
	await p.click("#useKey");
	await p.fill("#question", "What are your terms?");
	await p.click("#answer");
	await p.waitForSelector("#answer:enabled");
	assert.equal(n, 2);
	assert.match(await p.innerText("#terms"), /13\.75.*Free cancellation/);
	assert.doesNotMatch(await p.innerText("#terms"), /999|no refunds/i);
});
test("one artifact keeps each network, asset policy and link map within its directory", async (t) => {
	const { checkout, merchant } = await pair(t);
	for (const [dir, url, names] of [
		[checkout, home, ["dowhat", "ember", "arena", "karpak"]],
		[merchant, shop, ["shop_oak_pine"]],
	]) {
		const load = async (file) =>
			JSON.parse(await readFile(join(dir, file), "utf8"));
		const site = validateManifest(await load("agent-manifest.json"));
		assert.deepEqual(
			site.networks.map((n) => n.name),
			names,
		);
		for (const ref of site.networks) {
			const node = await load(ref.hocon);
			assert.equal(node.tools[0].name, ref.front_man);
			assert.equal(node.metadata.description, ref.description);
		}
		const files = (await readdir(dir)).filter((f) =>
			f.endsWith(".network.json"),
		);
		assert.deepEqual(
			files.sort(),
			names.map((name) => name + ".network.json").sort(),
		);
		const links = await load("links.json");
		assert.deepEqual(
			links.networks,
			dir === merchant ? {} : { dowhat: { merchant: target } },
		);
		const html = await readFile(join(dir, "index.html"), "utf8");
		const scripts = html.match(/script-src ([^;]+)/)[1].split(" ");
		assert.ok(scripts.includes(url + "entry.js"));
		assert.ok(
			scripts.every(
				(src) =>
					src.startsWith(url) &&
					src.endsWith(".js") &&
					(dir !== checkout || !src.startsWith(shop)),
			),
		);
		const destinations = html.match(/connect-src ([^"]+)/)[1].split(" ");
		assert.ok(destinations.includes(url + "agent-manifest.json"));
		assert.ok(!destinations.includes(home) && !destinations.includes(shop));
		if (dir === checkout)
			assert.deepEqual(
				destinations.filter((dest) => dest.startsWith(shop)).sort(),
				["agent-manifest.json", "pricing.json", "shop_oak_pine.network.json"]
					.map((file) => shop + file)
					.sort(),
			);
	}
});
test("a sibling document cannot import the nested offer or impersonate the studio opener", async (t) => {
	const { p, errors } = await browser(t, 768);
	const sibling = home + "other.html";
	await p.route(sibling, (r) =>
		r.fulfill({ contentType: "text/html", body: "<title>Sibling</title>" }),
	);
	await p.goto(sibling);
	const result = await p.evaluate(async (home) => {
		const { approvedMerchant } = await import("./peer.js");
		let granted = false;
		try {
			await approvedMerchant();
			granted = true;
		} catch {}
		const messages = [];
		window.addEventListener("message", (e) => messages.push(e.data));
		const child = window.open(home);
		await new Promise((resolve) => {
			child.onload = resolve;
			setTimeout(resolve, 1000);
		});
		await new Promise((resolve) => setTimeout(resolve, 350));
		child.close();
		return { granted, messages };
	}, home);
	assert.deepEqual(result, { granted: false, messages: [] });
	assert.deepEqual(errors, []);
});

test("the selected studio binds its name, service and workshop to the published offer", async (t) => {
	const { p, errors } = await browser(t, 390);
	await p.goto(home + "?merchant=shop_oak_pine");
	await p.click("#connect");
	await p.waitForSelector("#selected:visible");
	for (const name of [
		"a workshop",
		"a service",
		"Oak & Pine",
		"a print workshop at Oak and Pine",
		"a botanical print workshop",
	]) {
		await p.fill("#request", "Dinner + " + name + " under $55");
		await p.click("#run");
		await p.waitForSelector("#approval[open]");
		assert.match(await p.innerText("#proposal"), /Oak & Pine[\s\S]*51\.75/);
		await p.click("#declineBooking");
		await p.waitForSelector("#run:enabled");
		assert.ok(await p.isDisabled("#receipt"));
	}
	await p.fill("#request", "Dinner and parking at Oak & Pine under $55");
	await p.click("#send");
	assert.ok(await p.isDisabled("#mandate"));
	assert.deepEqual(errors, []);
});
test("local studio answers separate known details from unpublished terms and never book", async (t) => {
	const { p, errors } = await browser(t, 390);
	await p.goto(shop);
	await p.click("#askStudio");
	for (const [q, a] of [
		["", /enter/i],
		["Are materials included?", /cotton paper/i],
		["What time does it start?", /time.*not published/i],
		["Is parking included?", /parking.*not published/i],
		["Can I cancel for free?", /free cancellation/i],
		["Can you book two seats?", /cannot book/i],
		["When is the refund deadline?", /deadline.*not published/i],
		["Can I bring a dog?", /not published/i],
	]) {
		await p.fill("#question", q);
		await p.click("#answer");
		await p.waitForSelector("#answer:enabled");
		assert.match(await p.innerText("#terms"), a, q);
	}
	assert.deepEqual(errors, []);
});

const readSet = [
	"agent-manifest.json",
	"shop_oak_pine.network.json",
	"pricing.json",
];
test("an imported quote is checked before signing and again after approval, with no read for a refusal", async (t) => {
	const { p, errors, visits, replace } = await browser(t, 390);
	await p.goto(home + "?merchant=shop_oak_pine");
	await p.click("#connect");
	await p.waitForSelector("#selected:visible");
	assert.deepEqual(visits, readSet);
	assert.ok(await p.isDisabled("#mandate"));
	const text = "Dinner and Oak & Pine under $55, free cancellation";
	await p.fill("#request", text);
	await p.click("#send");
	await p.waitForSelector("#approval[open]");
	assert.match(await p.innerText("#proposal"), /51\.75.*180 m/);
	assert.deepEqual(visits.splice(0), [...readSet, ...readSet]);
	await p.click("#declineBooking");
	await p.waitForSelector("#run:enabled");
	assert.deepEqual(visits, []);
	assert.ok(await p.isDisabled("#receipt"));
	for (const before of [true, false])
		for (const terms of [
			{ price: "14.75" },
			{ cancellation: "none" },
			"missing",
		]) {
			replace();
			await p.fill("#request", text);
			if (before) replace(terms);
			await p.click("#run");
			if (!before) {
				await p.waitForSelector("#approval[open]");
				assert.deepEqual(visits.splice(0), readSet);
				replace(terms);
				await p.click("#confirmBooking");
			}
			await p.waitForSelector("#run:enabled");
			assert.deepEqual(visits.splice(0), readSet);
			assert.ok(await p.isDisabled("#receipt"));
			if (before) assert.ok(await p.isDisabled("#mandate"));
			assert.ok(!(await p.isVisible("#approval")));
			assert.match(await p.innerText("#problem"), /\$0\.00/);
			await p.click("#conflict");
			assert.match(
				await p.innerText("#detail"),
				terms === "missing"
					? /unavailable/i
					: terms.price
						? /14\.75/
						: /non-refundable/i,
			);
			await p.keyboard.press("Escape");
		}
	replace();
	await p.fill("#request", text + " within 179 m");
	await p.click("#run");
	await p.waitForSelector("#problem:visible");
	assert.ok(await p.isDisabled("#receipt"));
	await p.fill("#request", text + " within 180 m");
	await p.click("#run");
	await p.click("#confirmBooking");
	await p.waitForSelector("#receipt:enabled");
	await p.click("#mandate");
	const plan = JSON.parse(await p.textContent("#payload")).claims
		.constraints[0];
	assert.equal(plan.selection.id, "shop_oak_pine");
	assert.equal(plan.selection.price, 1375);
	assert.equal(plan.selection.distanceMeters, 180);
	await p.keyboard.press("Escape");
	await p.click("#identity");
	assert.match(await p.innerText("#detailSummary"), /sample.*signature.*key/i);
	assert.deepEqual(errors, []);
});
test("every simulated change blocks settlement and requires separate approval to recover", async (t) => {
	const { p, errors } = await browser(t, 1280);
	await p.goto(home);
	await p.click("#tryExample");
	for (const [value, expected] of [
		["price", /53\.00/],
		["policy", /non-refundable/i],
		["fee", /2\.00/],
		["expiry", /expired/i],
		["merchant", /merchant/i],
	]) {
		await p.click("#run");
		await p.waitForSelector("#approval[open]");
		assert.equal(await p.inputValue("#change"), "");
		await p.selectOption("#change", value);
		await p.click("#confirmBooking");
		await p.waitForSelector("#run:enabled");
		assert.ok(await p.isDisabled("#receipt"));
		assert.match(await p.innerText("#problem"), /\$0\.00/);
		await p.click("#stamp");
		assert.match(await p.innerText("#plain"), expected);
		await p.keyboard.press("Escape");
	}
	await p.click("#run");
	await p.click("#confirmBooking");
	await p.waitForSelector("#receipt:enabled");
	assert.match(await p.innerText("#direct"), /52\.00/);
	assert.deepEqual(errors, []);
});

test("the consumer handoff states the workshop, full terms and source once before consent", async (t) => {
	const { p, visits, errors } = await browser(t, 390);
	await p.goto(shop);
	await p.click("#checkout");
	await p.waitForSelector("#builder:visible");
	const panel = await p.innerText("#builder");
	for (const term of [
		/Oak & Pine/,
		/print workshop/i,
		/13\.75/,
		/free cancellation/i,
		/180 m/,
		/no.+charge/i,
		/three public files/i,
	])
		assert.match(panel, term);
	assert.doesNotMatch(panel, /builder|zerocut-init|approved merchant url/i);
	assert.equal(await p.isVisible("#peerURL"), false);
	assert.ok(await p.isVisible("#connect"));
	assert.deepEqual(visits, []);
	assert.equal((panel.match(/rockaneroll\.github\.io/g) ?? []).length, 1);
	await p.click("#demoTab");
	assert.deepEqual(visits, []);
	assert.ok(!(await p.isVisible("#selected")));
	await p.click("#builderTab");
	assert.ok(await p.isEditable("#peerURL"));
	assert.ok(await p.isVisible("#business"));
	await p.waitForSelector("#approved:enabled");
	await p.fill("#peerURL", "");
	await p.click("#approved");
	assert.equal(await p.inputValue("#peerURL"), target);
	assert.deepEqual(visits, []);
	assert.deepEqual(errors, []);
});
