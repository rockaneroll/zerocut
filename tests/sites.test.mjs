import test from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { serve } from "../scripts/server.mjs";
import { buildSites } from "../scripts/sites.mjs";
import { validateManifest, binding } from "../src/discovery.ts";
import { merchantQuote } from "../src/peer.ts";
import { checkSource } from "../scripts/hygiene.mjs";

const home = "https://checkout.example",
	shop = "https://studio.example";
const read = (path) => readFile(path, "utf8");
async function prepare(t) {
	const parent = await mkdtemp(join(tmpdir(), "two-sites-"));
	t.after(() => rm(parent, { recursive: true, force: true }));
	return join(parent, "sites");
}
test("production folders bind one approved merchant, with no local defaults or overwrite", async (t) => {
	const dir = await prepare(t);
	for (const [a, b] of [
		[home, home],
		[home, "http://studio.example"],
		[home, shop + "/etc"],
		["https://localhost", shop],
		[home, "https://127.0.0.1"],
		["", shop],
		[home, shop + "?key=1"],
		[home, "https://test@studio.example"],
		[home, "https://*.example"],
	]) {
		await assert.rejects(buildSites(dir, a, b));
		await assert.rejects(readdir(dir));
	}
	const { checkout, merchant } = await buildSites(dir, home, shop);
	await writeFile(join(dir, "keep"), "existing");
	await assert.rejects(buildSites(dir, home, shop));
	assert.equal(await read(join(dir, "keep")), "existing");
	const load = async (folder, file) =>
		JSON.parse(await read(join(folder, file)));
	const manifest = validateManifest(
		await load(checkout, "agent-manifest.json"),
	);
	assert.deepEqual(manifest.allowed_peers, [shop]);
	assert.equal(
		binding(manifest, await load(checkout, "links.json")).merchant,
		shop + "/shop_oak_pine",
	);
	const quote = await merchantQuote((file) => load(merchant, file));
	assert.equal(quote.price, 1375);
	for (const folder of [checkout, merchant]) {
		const policy = await read(join(folder, "_headers"));
		assert.ok(policy.includes("Access-Control-Allow-Origin: *"));
		assert.doesNotMatch(policy, /localhost|127\.0\.0\.1|unsafe-inline/);
		assert.match(policy, /script-src 'self'/);
	}
	assert.ok((await read(join(checkout, "_headers"))).includes(shop));
	assert.ok(
		(await read(join(merchant, "index.html"))).includes(
			home + "/?merchant=shop_oak_pine",
		),
	);
	for (const file of [
		"merchant/.env",
		"merchant/unknown.html",
		"merchant/notes.md",
	])
		assert.throws(() => checkSource(file, "test"));
});
for (const width of [390, 768, 1280])
	test(
		"merchant handoff with explicit approval and verified checkout at " + width,
		async (t) => {
			const { checkout, merchant } = await buildSites(
				await prepare(t),
				home,
				shop,
			);
			const b = await chromium.launch();
			t.after(() => b.close());
			const p = await b.newPage({
				viewport: { width, height: 844 },
				reducedMotion: "reduce",
			});
			p.setDefaultTimeout(5000);
			const seen = [],
				errors = [];
			p.on("console", (m) => {
				if (m.type() === "error") errors.push(m.text());
			});
			p.on("pageerror", (e) => errors.push(e.message));
			const origins = new Map([
				[home, await serve(t, { production: true, root: checkout })],
				[shop, await serve(t, { production: true, root: merchant })],
			]);
			await p.route("**/*", async (r) => {
				const req = r.request(),
					u = new URL(req.url()),
					base = origins.get(u.origin);
				if (!base) {
					errors.push("unknown");
					return r.abort();
				}
				if (u.origin === shop && req.resourceType() === "fetch") {
					seen.push(u.pathname + u.search);
					const headers = await req.allHeaders();
					for (const name of [
						"cookie",
						"authorization",
						"x-api-key",
						"referer",
					])
						assert.ok(!headers[name]);
				}
				const res = await fetch(base + u.pathname);
				return r.fulfill({
					status: res.status,
					headers: Object.fromEntries(res.headers),
					body: Buffer.from(await res.arrayBuffer()),
				});
			});
			await p.goto(shop);
			assert.match(await p.innerText("h1"), /Oak & Pine/);
			assert.match(await p.innerText("main"), /\$13\.75/);
			assert.match(await p.innerText("main"), /Free cancellation/);
			assert.ok(
				await p.evaluate(
					() => document.documentElement.scrollWidth <= innerWidth,
				),
			);
			await p.click("#checkout");
			await p.waitForSelector("#builder:visible");
			assert.equal(await p.inputValue("#peerURL"), shop + "/shop_oak_pine");
			assert.deepEqual(seen, []);
			await p.click("#connect");
			await p.waitForSelector("#selected:visible");
			assert.deepEqual(seen, [
				"/agent-manifest.json",
				"/shop_oak_pine.network.json",
				"/pricing.json",
			]);
			assert.match(await p.innerText("#selected"), /Oak & Pine/);
			await p.click("#run");
			await p.waitForSelector("#receipt:enabled");
			assert.match(await p.innerText("#direct"), /\$51.75/);
			assert.ok(await p.isVisible("#stamp"));
			assert.deepEqual(
				seen,
				Array(3)
					.fill([
						"/agent-manifest.json",
						"/shop_oak_pine.network.json",
						"/pricing.json",
					])
					.flat(),
			);
			await p.click("#removePeer");
			await p.waitForSelector("#run:enabled");
			await p.goto(home + "/?merchant=unapproved");
			await p.waitForSelector("#run:enabled");
			assert.ok(!(await p.isVisible("#builder")));
			await p.click("#builderTab");
			await p.click("#approved");
			assert.equal(await p.inputValue("#peerURL"), shop + "/shop_oak_pine");
			await p.fill("#peerURL", "https://other.example/shop_oak_pine");
			await p.click("#connect");
			await p.waitForSelector("#peerError:visible");
			assert.deepEqual(
				seen,
				Array(3)
					.fill([
						"/agent-manifest.json",
						"/shop_oak_pine.network.json",
						"/pricing.json",
					])
					.flat(),
			);
			assert.deepEqual(errors, []);
		},
	);
test("the merchant handoff keeps the approved address readable and connection in view", async (t) => {
	const b = await chromium.launch();
	t.after(() => b.close());
	const origin = await serve(t, { production: true });
	const p = await b.newPage({ viewport: { width: 390, height: 844 } });
	p.setDefaultTimeout(2500);
	await p.goto(origin + "/?merchant=shop_oak_pine");
	await p.waitForSelector("#builder:visible");
	assert.match(await p.innerText("#peerPanel"), /127\.0\.0\.1:4174/);
	assert.ok(
		await p.evaluate(
			() =>
				document.querySelector("#connect").getBoundingClientRect().bottom <=
					innerHeight &&
				document.querySelector("#builder h1").getBoundingClientRect().top >= 0,
		),
	);
	await p.click("#demoTab");
	await p.click("#builderTab");
	assert.equal(await p.innerText("#builder h1"), "Merchant Node Builder");
});
test("even a self-consistent merchant cannot replace the advertised price or refund terms", async (t) => {
	const { kit } = await import("../src/builder.ts");
	const origin = await serve(t, { production: true });
	const b = await chromium.launch();
	t.after(() => b.close());
	const p = await b.newPage({ reducedMotion: "reduce" });
	p.setDefaultTimeout(3000);
	let price = "16.50",
		cancellation = "free";
	await p.route("http://127.0.0.1:4174/**", (r) => {
		const files = kit({
			name: "Oak & Pine",
			category: "service",
			price,
			cancellation,
		});
		const body = files[new URL(r.request().url()).pathname.slice(1)];
		return r.fulfill({
			body,
			contentType: "application/json",
			headers: { "Access-Control-Allow-Origin": "*" },
		});
	});
	await p.goto(origin + "/?merchant=shop_oak_pine");
	await p.waitForSelector("#builder:visible");
	for (const [next, terms] of [
		["16.50", "free"],
		["13.75", "none"],
	]) {
		price = next;
		cancellation = terms;
		await p.click("#connect");
		await p.waitForSelector("#connect:enabled");
		assert.ok(await p.isVisible("#peerError"));
		assert.match(await p.innerText("#peerError"), /changed|terms/i);
		assert.ok(!(await p.isVisible("#selected")));
		assert.ok(await p.isDisabled("#receipt"));
	}
	cancellation = "free";
	await p.click("#connect");
	await p.waitForSelector("#selected:visible");
	assert.match(await p.innerText("#selected"), /13\.75/);
});
