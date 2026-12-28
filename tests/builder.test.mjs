import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { serve } from "../scripts/server.mjs";
import { validateManifest, validateNetwork } from "../src/discovery.ts";
import { kit } from "../src/builder.ts";

const merchant = {
	name: "Oak & Pine",
	category: "service",
	price: "18.50",
	cancellation: "free",
};
function verify(files) {
	const site = validateManifest(JSON.parse(files["agent-manifest.json"]));
	const ref = site.networks[0];
	const node = validateNetwork(ref, JSON.parse(files[ref.hocon.slice(2)]));
	const pricing = JSON.parse(files["pricing.json"]);
	assert.equal(pricing.x402Version, 2);
	assert.equal(pricing.accepts[0].amount, "18500000");
	assert.equal(pricing.accepts[0].scheme, "exact");
	assert.equal(node.metadata.merchant.price, 1850);
	assert.match(files._headers, /Access-Control-Allow-Origin: \*/);
	assert.equal(JSON.parse(files["links.json"]).version, 1);
	assert.match(files["webmcp.js"], /registerTool/);
}
test("merchant categories produce valid portable networks and exact cents", () => {
	for (const category of ["parking", "restaurant", "service"])
		verify(kit({ ...merchant, category }));
	for (const change of [
		{ price: "" },
		{ price: "0" },
		{ price: "-4" },
		{ price: "1.001" },
		{ price: "2e5" },
		{ name: "" },
		{ name: "<script>" },
		{ name: "../../bad" },
		{ category: "other" },
		{ cancellation: "" },
	]) {
		assert.throws(() => kit({ ...merchant, ...change }));
	}
});
test("CLI emits identical validated files and refuses to overwrite", async (t) => {
	const root = await mkdtemp(join(tmpdir(), "zc-"));
	t.after(() => rm(root, { recursive: true, force: true }));
	const out = join(root, "node");
	const run = (...args) =>
		spawnSync(
			process.execPath,
			["bin/zerocut-init.mjs", "--out", out, ...args],
			{ timeout: 3000, encoding: "utf8" },
		);
	const args = [
		"--name",
		merchant.name,
		"--type",
		"service",
		"--price",
		merchant.price,
	];
	assert.notEqual(run().status, 0);
	assert.notEqual(run(...args, "--price", "-4").status, 0);
	assert.deepEqual(await readdir(root), []);
	assert.equal(run(...args).status, 0);
	assert.notEqual(run(...args, "--name", "Something else").status, 0);
	const files = {};
	for (const name of await readdir(out))
		files[name] = await readFile(join(out, name), "utf8");
	assert.deepEqual(files, kit(merchant));
	verify(files);
});
test("browser builder checks inputs immediately, downloads the same files and registers a usable quote", async (t) => {
	const origin = await serve(t, { production: true });
	const browser = await chromium.launch();
	t.after(() => browser.close());
	for (const width of [375, 1260]) {
		const page = await browser.newPage({ viewport: { width, height: 820 } });
		page.setDefaultTimeout(3500);
		const errors = [];
		page.on("pageerror", (e) => errors.push(e.message));
		await page.goto(origin);
		await page.getByRole("button", { name: "Merchant Node Builder" }).click();
		assert.equal(await page.locator("#files a").count(), 0);
		await page.fill("#business", merchant.name);
		await page.selectOption("#category", merchant.category);
		await page.fill("#price", "1.333");
		assert.equal(await page.locator("#files a").count(), 0);
		await page.fill("#price", merchant.price);
		await page.getByText("Schema valid", { exact: true }).waitFor();
		const files = kit(merchant);
		for (const [name, text] of Object.entries(files)) {
			const link = page.locator('#files a[download="' + name + '"]');
			const pending = page.waitForEvent("download");
			await link.click();
			const download = await pending;
			assert.equal(await readFile(await download.path(), "utf8"), text);
		}
		assert.equal(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
			true,
		);
		await page.evaluate(() =>
			Object.defineProperty(document, "modelContext", {
				value: {
					registerTool: (tool) => {
						window.tool = tool;
					},
				},
			}),
		);
		await assert.rejects(
			page.addScriptTag({ content: files["webmcp.js"] }),
			/Content Security Policy/i,
		);
		assert.equal(await page.evaluate(() => typeof window.tool), "undefined");
		const url = origin + "/webmcp.js";
		await page.route(url, (route) =>
			route.fulfill({
				contentType: "text/javascript",
				body: files["webmcp.js"],
			}),
		);
		await page.addScriptTag({ url });
		const result = await page.evaluate(() => window.tool.execute({}));
		assert.equal(JSON.parse(result.content[0].text).price, 1850);
		await page.fill("#business", "");
		assert.equal(await page.locator("#files a").count(), 0);
		assert.deepEqual(errors, []);
	}
});

test("the storefront ZIP matches the CLI and verifies offline without executing the imported files", async (t) => {
	const root = await mkdtemp(join(tmpdir(), "storefront-"));
	t.after(() => rm(root, { recursive: true, force: true }));
	const origin = await serve(t, { production: true });
	const browser = await chromium.launch();
	t.after(() => browser.close());
	const p = await browser.newPage({
		viewport: { width: 390, height: 844 },
		reducedMotion: "reduce",
	});
	p.setDefaultTimeout(4000);
	const errors = [];
	p.on("pageerror", (e) => errors.push(e.message));
	await p.route("**/*", (r) => {
		if (new URL(r.request().url()).origin === origin) return r.continue();
		errors.push("unexpected network");
		return r.abort();
	});
	await p.goto(origin);
	await p.click("#builderTab");
	assert.ok(await p.isDisabled("#downloadKit"));
	for (const category of ["service", "restaurant", "parking"]) {
		await p.fill("#business", "Oak & Pine");
		await p.selectOption("#category", category);
		await p.fill("#price", "13.75");
		assert.equal(await p.isVisible("#walk"), category !== "restaurant");
		if (category !== "restaurant") await p.fill("#walk", "230");
		assert.match(await p.innerText("#shopPreview"), /Oak & Pine[\s\S]*13\.75/);
		const pending = p.waitForEvent("download");
		await p.click("#downloadKit");
		const file = await pending;
		assert.equal(file.suggestedFilename(), "shop_oak_pine.zip");
		const out = join(root, category);
		const unzip = spawnSync("unzip", ["-q", await file.path(), "-d", out], {
			timeout: 4000,
		});
		assert.equal(unzip.status, 0);
		const cli = out + "-cli";
		const run = spawnSync(
			process.execPath,
			[
				"bin/zerocut-init.mjs",
				"--storefront",
				"--distance",
				"230",
				"--type",
				category,
				"--name",
				"Oak & Pine",
				"--price",
				"13.75",
				"--out",
				cli,
			],
			{ timeout: 4000 },
		);
		assert.equal(run.status, 0);
		const expected = kit({
			...merchant,
			category,
			price: "13.75",
			distance: "230",
		});
		expected._headers +=
			"  Content-Security-Policy: default-src 'none'; base-uri 'none'; object-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'; form-action 'none'\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n";
		assert.deepEqual(
			(await readdir(out)).sort(),
			[...Object.keys(expected), "index.html", "store.css"].sort(),
		);
		for (const name of await readdir(out)) {
			const text = await readFile(join(out, name), "utf8");
			assert.equal(text, await readFile(join(cli, name), "utf8"));
			if (name in expected) assert.equal(text, expected[name]);
			if (name.endsWith(".network.json"))
				assert.equal(
					JSON.parse(text).metadata.merchant.distanceMeters,
					category === "restaurant" ? 0 : 230,
				);
			if (name === "index.html") {
				assert.match(text, /Oak &amp; Pine/);
				assert.match(text, /webmcp\.js/);
				assert.match(text, /simulat/i);
			}
		}
		const files = await Promise.all(
			(await readdir(out)).map(async (name) => ({
				name,
				mimeType: "application/octet-stream",
				buffer: await readFile(join(out, name)),
			})),
		);
		await p.setInputFiles("#verifyFiles", files);
		await p.waitForFunction(() =>
			document.querySelector("#installResult").textContent.includes("Verified"),
		);
		await p.setInputFiles(
			"#verifyFiles",
			files.map((f) =>
				f.name === "webmcp.js"
					? { ...f, buffer: Buffer.from("window.injected=true") }
					: f,
			),
		);
		await p.waitForFunction(() =>
			document.querySelector("#installResult").textContent.includes("Invalid"),
		);
		assert.equal(await p.evaluate(() => window.injected), undefined);
		await p.setInputFiles(
			"#verifyFiles",
			files.filter((f) => f.name !== "pricing.json"),
		);
		assert.match(await p.innerText("#installResult"), /invalid/i);
		assert.ok(
			await p.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		);
	}
	await p.fill("#price", "");
	assert.ok(await p.isDisabled("#downloadKit"));
	assert.ok(!(await p.isVisible("#shopPreview")));
	assert.deepEqual(errors, []);
});

test("downloaded storefront renders public file links with a readable quote and no outside requests", async (t) => {
	const { storefrontFiles } = await import("../src/storefront.ts");
	const { writeKit } = await import("../bin/zerocut-init.mjs");
	const root = await mkdtemp(join(tmpdir(), "storefront-read-"));
	t.after(() => rm(root, { recursive: true, force: true }));
	const out = join(root, "demo");
	const files = storefrontFiles({
		...merchant,
		name: "Oak & Pine",
		distance: "294",
		cancellation: "none",
	});
	await writeKit(out, files);
	const origin = await serve(t, { production: true, root: out });
	const browser = await chromium.launch();
	t.after(() => browser.close());
	const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
	const errors = [];
	p.on("pageerror", (e) => errors.push(e.message));
	p.on("response", (r) => {
		if (!r.ok()) errors.push(r.status());
	});
	await p.route("**/*", (r) => {
		if (new URL(r.request().url()).origin === origin) return r.continue();
		errors.push("unexpected network");
		return r.abort();
	});
	await p.goto(origin);
	const text = await p.innerText("main");
	for (const term of [
		/Oak & Pine/,
		/18\.50/,
		/294 m/,
		/non-refundable/i,
		/simulated/i,
	])
		assert.match(text, term);
	assert.ok(
		await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
	);
	const hrefs = await p
		.locator("a")
		.evaluateAll((as) => as.map((a) => a.getAttribute("href")));
	for (const name of Object.keys(kit(merchant)).filter((n) => n !== "_headers"))
		assert.ok(hrefs.includes("./" + name), name);
	assert.deepEqual(errors, []);
});
