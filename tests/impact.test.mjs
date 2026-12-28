import test from "node:test";
import assert from "node:assert/strict";
import { journey, home } from "./journey.mjs";
import { kit } from "../src/builder.ts";
import { readFile } from "node:fs/promises";

test("monthly estimate scales the accepted basket only and protects the receipt across edits", async (t) => {
	const { p } = await journey(t);
	await p.click("#run");
	await p.waitForSelector("#receipt:enabled");
	const receipt = async () => {
		await p.click("#receipt");
		const data = await p.innerText("#payload");
		await p.keyboard.press("Escape");
		return data;
	};
	const before = await receipt();
	await p.click("#assumptions summary");
	const output = () => p.innerText("#monthly");
	assert.match(await output(), /52\.00.*28%.*14\.56.*300.*4,?368\.00/s);
	assert.match(await p.innerText("#assumptions"), /processing.*operating/i);
	await p.selectOption("#rate", "15");
	await p.fill("#volume", "23");
	assert.match(await output(), /7\.80.*23.*179\.40/s);
	const fixed = await output();
	await p.selectOption("#buyerFee", "0");
	assert.equal(await output(), fixed);
	for (const n of ["", "-1", "2.5", "1e3", "100001"]) {
		await p.fill("#volume", n);
		assert.match(await output(), /whole/i);
		assert.doesNotMatch(await output(), /\$/);
	}
	await p.fill("#volume", "0");
	assert.match(await output(), /0\.00/);
	await p.click("#defaultFees");
	assert.equal(await p.inputValue("#volume"), "300");
	assert.match(await output(), /4,?368\.00/);
	assert.equal(await receipt(), before);
	await p.fill("#request", "Dinner only tomorrow at 7 pm under $45");
	await p.click("#run");
	await p.click("#confirmBooking");
	await p.waitForSelector("#receipt:enabled");
	if (!(await p.isVisible("#volume"))) await p.click("#assumptions summary");
	assert.match(await output(), /38\.00.*10\.64.*3,?192\.00/s);
});
test("published fee examples identify scope and keep assumptions separate", async () => {
	const s = await readFile("README.md", "utf8");
	for (const x of [
		"https://merchants.doordash.com/en-us/products/marketplace",
		"https://www.airbnb.com/help/article/1857",
		"15%",
		"25%",
		"30%",
		"delivery",
		"experiences",
		"2026-12-28",
		"processing",
	])
		assert.ok(s.includes(x), x);
});
const studio = {
	name: "Oak & Pine",
	price: "13.75",
	category: "service",
	cancellation: "free",
	distance: "180",
};
async function builder(t) {
	const page = await journey(t);
	const { p } = page;
	await p.click("#builderTab");
	await p.click("#install summary");
	assert.ok(await p.isDisabled("#checkListing"));
	await p.fill("#business", studio.name);
	await p.selectOption("#category", "service");
	await p.fill("#price", studio.price);
	return page;
}
test("publishing check requires exact approved HTTPS, wildcard CORS and live matching terms", async (t) => {
	const { p, visits } = await builder(t);
	const check = async () => {
		await p.click("#checkListing");
		await p.waitForSelector("#checkListing:enabled");
		return p.innerText("#listingResult");
	};
	assert.deepEqual(visits, []);
	assert.match(await check(), /CORS/);
	let issue = "";
	const seen = [];
	await p.route(home + "merchant/*.json", async (r) => {
		const name = r.request().url().split("/").at(-1);
		seen.push(name);
		const files = kit({
			...studio,
			...(issue === "change" ? { price: "14.75" } : {}),
		});
		return r.fulfill({
			contentType: "application/json",
			body: files[name],
			headers: issue === name ? {} : { "Access-Control-Allow-Origin": "*" },
		});
	});
	assert.match(await check(), /HTTPS.*CORS.*discover.*match/is);
	assert.equal(new Set(seen).size, 3);
	for (const file of [...new Set(seen)]) {
		issue = file;
		assert.match(await check(), /CORS/);
		assert.doesNotMatch(await p.innerText("#listingResult"), /discoverable/i);
	}
	issue = "change";
	assert.match(await check(), /changed|different|mismatch/i);
	issue = "";
	await p.fill("#price", "13.76");
	assert.equal(await p.innerText("#listingResult"), "");
	assert.match(await check(), /changed|different|mismatch/i);
	await p.fill("#price", "13.75");
	await p.selectOption("#cancellation", "none");
	assert.match(await check(), /changed|different|mismatch/i);
	await p.fill("#business", "Another Studio");
	seen.length = 0;
	assert.match(await check(), /not (approved|listed)/i);
	assert.deepEqual(seen, []);
	await p.fill("#price", "");
	assert.ok(await p.isDisabled("#checkListing"));
	assert.equal(await p.innerText("#listingResult"), "");
	assert.ok(await p.isDisabled("#receipt"));
});
test("editing a kit invalidates a pending listing check", async (t) => {
	const { p } = await builder(t);
	let unblock;
	const gate = new Promise((done) => {
		unblock = done;
	});
	const files = kit(studio);
	await p.route(home + "merchant/*.json", async (r) => {
		await gate;
		return r.fulfill({
			contentType: "application/json",
			body: files[r.request().url().split("/").at(-1)],
			headers: { "Access-Control-Allow-Origin": "*" },
		});
	});
	const started = p.waitForRequest(home + "merchant/agent-manifest.json");
	await p.click("#checkListing");
	await started;
	assert.ok(await p.isDisabled("#checkListing"));
	await p.fill("#business", "Changed");
	unblock();
	await p.waitForLoadState("networkidle");
	assert.equal(await p.innerText("#listingResult"), "");
	assert.ok(await p.isEnabled("#checkListing"));
});
test("the sample is optional, checks public JSON only on demand and never sends form fields", async (t) => {
	const { p, visits } = await journey(t);
	await p.click("#builderTab");
	await p.click("#studioSample");
	assert.equal(await p.inputValue("#business"), studio.name);
	assert.equal(await p.inputValue("#price"), studio.price);
	assert.equal(await p.inputValue("#category"), "service");
	assert.ok(await p.isEnabled("#downloadKit"));
	assert.deepEqual(visits, []);
	await p.click("#install summary");
	await p.fill("#walk", "250");
	const files = kit(studio);
	const paths = [];
	await p.route(home + "merchant/**", async (r) => {
		const request = r.request();
		const u = new URL(request.url());
		paths.push([
			request.method(),
			u.search,
			request.postData(),
			request.headers().referer,
		]);
		return r.fulfill({
			contentType: "application/json",
			body: files[u.pathname.split("/").at(-1)],
			headers: { "Access-Control-Allow-Origin": "*" },
		});
	});
	await p.click("#checkListing");
	await p.waitForSelector("#checkListing:enabled");
	assert.match(await p.innerText("#listingResult"), /different|mismatch/i);
	assert.deepEqual(paths, Array(3).fill(["GET", "", null, undefined]));
});
import { buildSites } from "../scripts/sites.mjs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { serve } from "../scripts/server.mjs";

test("a generated merchant on its own approved HTTPS origin exposes the wildcard for browser discovery", async (t) => {
	const temp = await mkdtemp(join(tmpdir(), "listing-"));
	t.after(() => rm(temp, { recursive: true, force: true }));
	const base = "https://checkout.example",
		peer = "https://studio.example";
	const { checkout, merchant } = await buildSites(
		join(temp, "sites"),
		base,
		peer,
	);
	const original = await readFile(join(merchant, "_headers"), "utf8");
	const headers = Object.fromEntries(
		original
			.trim()
			.split("\n")
			.slice(1)
			.map((line) => line.trim().split(": ")),
	);
	const { p } = await journey(t);
	let mask = false;
	await p.route("**/*", async (r) => {
		const url = new URL(r.request().url());
		if (![base, peer].includes(url.origin)) return r.abort();
		const isShop = url.origin === peer;
		const h = isShop ? { ...headers } : {};
		if (mask) delete h["Access-Control-Expose-Headers"];
		return r.fulfill({
			path: join(
				isShop ? merchant : checkout,
				url.pathname === "/" ? "index.html" : url.pathname,
			),
			headers: h,
		});
	});
	await p.goto(base);
	await p.click("#builderTab");
	await p.click("#studioSample");
	await p.click("#install summary");
	for (const hide of [false, true]) {
		mask = hide;
		await p.click("#checkListing");
		await p.waitForSelector("#checkListing:enabled");
		const text = await p.innerText("#listingResult");
		if (hide) assert.doesNotMatch(text, /discoverable/i);
		else assert.match(text, /HTTPS.*CORS.*discover.*match/is);
	}
	const local = await serve(t, { production: true, root: merchant });
	const res = await fetch(local + "/pricing.json");
	assert.equal(
		res.headers.get("access-control-expose-headers"),
		"Access-Control-Allow-Origin",
	);
	assert.ok(res.headers.get("content-security-policy"));
	await writeFile(
		join(merchant, "_headers"),
		original.replace(
			"Expose-Headers: Access-Control-Allow-Origin",
			"Expose-Headers: *",
		),
	);
	await assert.rejects(serve(t, { production: true, root: merchant }));
});
