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
