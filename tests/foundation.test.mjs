import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium } from "playwright";
import { serve } from "../scripts/server.mjs";

test("the build runs offline on a static origin with public discovery and a closed file root", async (t) => {
	const origin = await serve(t);
	const browser = await chromium.launch();
	t.after(() => browser.close());
	const page = await browser.newPage();
	await page.goto(origin);
	assert.match(await page.title(), /ZeroCut/);
	for (const path of [
		"/missing.json",
		"/package.json",
		"/%2e%2e/package.json",
		"/",
	]) {
		const response = await fetch(origin + path);
		assert.equal(response.status, path === "/" ? 200 : 404);
	}
	const response = await fetch(origin + "/status.json", {
		headers: { Origin: "https://example.org" },
	});
	assert.equal(response.headers.get("access-control-allow-origin"), "*");
	assert.equal((await response.json()).name, "ZeroCut");
});

test("runtime, dependencies and CI are pinned", async () => {
	const read = (path) => readFile(path, "utf8");
	const pkg = JSON.parse(await read("package.json"));
	assert.equal(process.version, "v" + pkg.engines.node);
	assert.equal((await read(".nvmrc")).trim(), pkg.engines.node);
	assert.ok(process.release.lts);
	assert.match(await read(".npmrc"), /^ignore-scripts=true$/m);
	for (const v of Object.values(pkg.devDependencies))
		assert.match(v, /^\d+\.\d+\.\d+$/);
	for (const cmd of [
		"typecheck",
		"lint",
		"build",
		"test",
		"validate:manifests",
	])
		assert.ok(pkg.scripts.check.includes("npm run " + cmd));
	assert.match(await read(".github/workflows/check.yml"), /npm run check/);
});
