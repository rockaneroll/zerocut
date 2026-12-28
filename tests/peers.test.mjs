import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { serve } from "../scripts/server.mjs";
import { validateManifest } from "../src/discovery.ts";
const local = async (file) => JSON.parse(await readFile("public/" + file));
test("exact peer origins exclude ambiguous, local and non-TLS destinations", async () => {
	const site = await local("agent-manifest.json");
	for (const origin of [
		"http://store.example",
		"https://localhost",
		"http://10.0.0.1",
		"https://192.168.2.3",
		"https://[::1]",
		"https://[::ffff:10.0.0.3]",
		"https://2130706433",
		"https://user@shop.example",
		"https://shop.example/path",
		"https://test.local",
		"http://127.0.0.2:4174",
		"https://shop.example?x",
		"https://metadata.google.internal",
	]) {
		assert.throws(
			() => validateManifest({ ...site, allowed_peers: [origin] }),
			origin,
		);
	}
	assert.equal(
		validateManifest({ ...site, allowed_peers: ["https://shop.example"] })
			.peer_policy.mode,
		"allowlist",
	);
});
async function setup(t, studio = false) {
	const origin = await serve(t);
	const root = await mkdtemp(join(tmpdir(), "shop-"));
	t.after(() => rm(root, { recursive: true, force: true }));
	const folder = join(root, "kit");
	execFileSync(
		process.execPath,
		[
			"bin/zerocut-init.mjs",
			"--out",
			folder,
			"--name",
			studio ? "Oak & Pine" : "Pine",
			"--type",
			"service",
			"--price",
			"13.75",
		],
		{ timeout: 3000 },
	);
	const visits = [];
	let fault = "";
	const server = createServer(async (req, res) => {
		visits.push({ path: req.url, headers: req.headers });
		if (req.url === "/") {
			res.writeHead(200, { "content-type": "text/html" });
			return res.end("<main>Partner</main>");
		}
		if (fault === "stall") return;
		if (fault !== "cors") res.setHeader("Access-Control-Allow-Origin", "*");
		res.setHeader("Content-Type", "application/json");
		if (fault === "redirect") {
			res.writeHead(302, { Location: origin + "/agent-manifest.json" });
			return res.end();
		}
		if (fault === "bytes")
			return res.end(JSON.stringify({ data: "é".repeat(20000) }));
		if (fault === "broken") return res.end("{");
		if (!/^\/[\w.-]+\.json$/.test(req.url)) return res.writeHead(404).end();
		const data = JSON.parse(await readFile(join(folder, req.url.slice(1))));
		if (fault === "schema" && data.metadata) data.metadata.merchant.price = -5;
		if (fault === "price" && data.accepts) data.accepts[0].amount = "1";
		if (fault === "escape" && data.networks)
			data.networks[0].hocon = "https://other.example/pine.json";
		if (fault === "name" && data.networks) data.networks[0].name = "wrong";
		res.end(JSON.stringify(data));
	});
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	t.after(() => {
		server.close();
		server.closeAllConnections();
	});
	const peer = "http://127.0.0.1:" + server.address().port;
	const target = peer + (studio ? "/shop_oak_pine" : "/shop_pine");
	const browser = await chromium.launch();
	t.after(() => browser.close());
	const page = await browser.newPage({ reducedMotion: "reduce" });
	page.setDefaultTimeout(4000);
	const site = await local("agent-manifest.json");
	await page.route(origin + "/agent-manifest.json", (r) =>
		r.fulfill({ json: { ...site, allowed_peers: [peer] } }),
	);
	await page.route(origin + "/links.json", (r) =>
		r.fulfill({
			json: { version: 1, networks: { dowhat: { merchant: target } } },
		}),
	);
	await page.goto(origin);
	return {
		origin,
		peer,
		page,
		visits,
		target,
		setFault: (x) => {
			fault = x;
		},
	};
}
for (const studio of [true, false])
	test(
		studio
			? "a CLI merchant on a second origin wins the reroute and both receipts verify"
			: "a generic CLI service settles directly and both receipts verify",
		async (t) => {
			const { page: p, peer, visits, target } = await setup(t, studio);
			await p
				.context()
				.addCookies([{ name: "account", value: "private", url: peer }]);
			await p.click("#builderTab");
			await p.fill("#peerURL", target);
			await p.click("#connect");
			await p.locator("#run:visible").waitFor();
			await p.click("#run");
			await p.locator("#receipt:enabled").waitFor();
			assert.ok((await p.innerText("#direct")).includes("$51.75"));
			await p.click("#conflict");
			if (studio) assert.match(await p.innerText("#detail pre"), /SURGE/);
			else {
				assert.ok(await p.isHidden("#stamp"));
				assert.deepEqual(JSON.parse(await p.innerText("#detail pre")), {
					decision: "ACCEPT",
					violations: [],
				});
			}
			await p.keyboard.press("Escape");
			await p.click("#receipt");
			const evidence = JSON.parse(await p.innerText("#detail pre"));
			assert.equal(evidence.receipts.length, 2);
			assert.equal(evidence.receipts[1].claims.cents, 5174);
			assert.equal(
				evidence.receipts[1].claims.resourceUrl,
				studio
					? "https://karpak.example/shop_oak_pine/booking"
					: "https://karpak.example/shop_pine/booking",
			);
			assert.equal(
				await p.evaluate(async (data) => {
					const { verifyReceipt } = await import("/core/settlement.js");
					const key = await crypto.subtle.importKey(
						"jwk",
						data.publicKey,
						{ name: "ECDSA", namedCurve: "P-256" },
						false,
						["verify"],
					);
					return (
						await Promise.all(
							data.receipts.map((r) => verifyReceipt(key, r, r.claims.mandate)),
						)
					).every(Boolean);
				}, evidence),
				true,
			);
			assert.deepEqual(
				visits.map((v) => v.path),
				Array(3)
					.fill([
						"/agent-manifest.json",
						studio ? "/shop_oak_pine.network.json" : "/shop_pine.network.json",
						"/pricing.json",
					])
					.flat(),
			);
			for (const v of visits)
				for (const name of ["authorization", "cookie", "referer", "x-api-key"])
					assert.ok(!v.headers[name]);
		},
	);
test("permission, CORS, byte limit, timeout, schema, price and redirect errors preserve the previous selection", async (t) => {
	const { page: p, peer, visits, target, setFault } = await setup(t);
	await p.click("#builderTab");
	await p.fill("#business", "Brook");
	await p.fill("#price", "13");
	await p.selectOption("#category", "service");
	await p.click("#useKit");
	for (const url of [
		peer + "/another",
		"http://127.0.0.1:1/shop_pine",
		peer + "/shop_pine?secret=1",
	]) {
		await p.click("#builderTab");
		await p.fill("#peerURL", url);
		await p.click("#connect");
		await p.locator("#peerError:visible").waitFor();
	}
	assert.equal(visits.length, 0);
	for (const fault of [
		"cors",
		"broken",
		"schema",
		"price",
		"bytes",
		"redirect",
		"name",
		"escape",
		"stall",
	]) {
		setFault(fault);
		await p.fill("#peerURL", target);
		await p.click("#connect");
		await p.locator("#connect:enabled").waitFor();
		assert.ok(await p.isVisible("#peerError"), fault);
	}
	await p.click("#demoTab");
	await p.click("#run");
	await p.locator("#receipt:enabled").waitFor();
	assert.match(await p.innerText("#direct"), /\$51\.00/);
	assert.match(await p.innerText("#selection"), /Brook/);
	await p.click("#removePeer");
	await p.click("#run");
	await p.locator("#receipt:enabled").waitFor();
	assert.match(await p.innerText("#direct"), /\$52\.00/);
});
test("configured caller discovers the inbound tool and invokes a read-only checkout", async (t) => {
	const { origin, peer, page: p } = await setup(t);
	await p.goto(peer);
	const result = await p.evaluate(async (origin) => {
		const site = await (await fetch(origin + "/agent-manifest.json")).json();
		const name = site.webmcp.name;
		const iframe = document.createElement("iframe");
		iframe.src = origin;
		const answer = new Promise((resolve, reject) => {
			const timer = setTimeout(() => reject(Error("No reply")), 3500);
			window.onmessage = (e) => {
				if (
					e.origin === origin &&
					e.source === iframe.contentWindow &&
					e.data.id === "inbound"
				) {
					clearTimeout(timer);
					resolve(e.data);
				}
			};
		});
		iframe.onload = () =>
			iframe.contentWindow.postMessage(
				{ id: "inbound", name, input: {} },
				origin,
			);
		document.body.append(iframe);
		return answer;
	}, origin);
	assert.equal(result.result.verified, true);
	assert.equal(result.result.total, 5200);
});

test("a pending peer load cannot invalidate a different checkout", async (t) => {
	const { page: p, target, setFault } = await setup(t);
	await p.click("#builderTab");
	setFault("stall");
	await p.fill("#peerURL", target);
	await p.click("#connect");
	assert.equal(await p.isDisabled("#demoTab"), true);
	assert.equal(await p.isDisabled("#useKit"), true);
	await p.locator("#peerError:visible").waitFor();
	assert.equal(await p.isEnabled("#demoTab"), true);
});
test("streaming limits count bytes even for syntactically valid JSON", async (t) => {
	const { page: p, origin } = await setup(t);
	await p.route(origin + "/multibyte.json", (r) =>
		r.fulfill({ json: { data: "é".repeat(19000) } }),
	);
	const result = await p.evaluate(async () => {
		const { jsonResource } = await import("/peer.js");
		try {
			await jsonResource(new URL("/multibyte.json", location.href));
			return "unexpected";
		} catch (e) {
			return e.message;
		}
	});
	assert.equal(result, "Network too large");
});

test("a configured router key never accompanies merchant discovery", async (t) => {
	const { page: p, target, visits } = await setup(t);
	const key = crypto.randomUUID();
	await p.click("#settings");
	await p.fill("#key", key);
	await p.click("#save");
	await p.click("#builderTab");
	await p.fill("#peerURL", target);
	await p.click("#connect");
	await p.waitForSelector("#run:enabled");
	assert.equal(visits.length, 3);
	assert.ok(!JSON.stringify(visits).includes(key));
});
