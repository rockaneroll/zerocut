import test from "node:test";
import assert from "node:assert/strict";
import {
	readFile,
	writeFile,
	mkdtemp,
	rm,
	symlink,
	readdir,
} from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
const read = (path) => readFile(path, "utf8");
test("the quickstart, protocol and timed walkthrough match the checkout", async () => {
	const pkg = JSON.parse(await read("package.json"));
	const doc = await read("README.md");
	const arch = await read("docs/architecture.md");
	const script = await read("docs/demo-script.md");
	for (const word of [
		"nvm install " + pkg.engines.node,
		"nvm use " + pkg.engines.node,
		"$37.44",
		"$14.56",
		"$72.00",
		"$52.00",
		"28%",
		"0%",
		"docs/architecture.md",
		"docs/demo-script.md",
		"Max walk",
		"Free cancellation",
		"Spend under",
		"cross-origin",
		"npm run screenshots",
		"npm run peer",
		"http://127.0.0.1:4174/shop_oak_pine",
	])
		assert.ok(doc.includes(word), word);
	assert.doesNotMatch(
		doc + arch + script,
		/Arena Garage|dinner and nearby parking/i,
	);
	for (const word of [
		"DoWhat",
		"KarPak",
		"AP2",
		"x402",
		"Intent Diff",
		"offer-receipt",
		"PAYMENT-REQUIRED",
		"PAYMENT-SIGNATURE",
		"PAYMENT-RESPONSE",
		"$0.01",
		"$51.99",
		"allowlist",
		"WebMCP",
	])
		assert.ok(arch.includes(word), word);
	const times = [...script.matchAll(/^\| (\d):(\d\d) /gm)].map(
		(m) => Number(m[1]) * 60 + Number(m[2]),
	);
	assert.ok(times.length >= 5);
	assert.equal(times[0], 0);
	assert.ok(times.every((v, i) => v < 120 && (!i || v > times[i - 1])));
	assert.ok(script.trim().split(/\s+/).length <= 260);
	for (const word of [
		"Run demo",
		"$45",
		"$0.00",
		"Merchant Builder",
		"Verified receipt",
	])
		assert.ok(script.includes(word), word);
	for (const name of ["screenshots", "peer", "hygiene"])
		assert.ok(pkg.scripts[name]);
	assert.ok(pkg.scripts.check.includes("npm run hygiene"));
});
test("hygiene rejects unpublishable inputs without echoing their contents", async () => {
	const { checkSource } = await import("../scripts/hygiene.mjs");
	assert.doesNotThrow(() =>
		checkSource("src/main.ts", "export const price = 1200;"),
	);
	for (const [file, body] of [
		["", ""],
		[".env.test", ""],
		["dist/main.js", ""],
		["docs/photo.png", ""],
		["src/main.ts", String.fromCodePoint(0x4e00)],
		["src/main.ts", ["", "Users", "test", "project"].join("/")],
		["src/main.ts", "ghp_" + "X".repeat(36)],
	]) {
		assert.throws(
			() => checkSource(file, body),
			(error) => !body || !error.message.includes(body),
		);
	}
});
test("second-origin quickstart only serves validated public quote data", async (t) => {
	const { servePeer } = await import("../scripts/peer.mjs");
	const dir = await mkdtemp(join(tmpdir(), "merchant-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const root = join(dir, "oak");
	await assert.rejects(servePeer(root, t));
	execFileSync(
		process.execPath,
		[
			"bin/zerocut-init.mjs",
			"--name",
			"Oak & Pine",
			"--type",
			"service",
			"--price",
			"13.75",
			"--out",
			root,
		],
		{ timeout: 3000 },
	);
	await writeFile(join(root, "extra.json"), "{}");
	const base = await servePeer(root, t);
	for (const path of [
		"agent-manifest.json",
		"shop_oak_pine.network.json",
		"pricing.json",
	]) {
		const res = await fetch(base + "/" + path);
		assert.equal(res.status, 200);
		assert.equal(res.headers.get("access-control-allow-origin"), "*");
		assert.deepEqual(
			await res.json(),
			JSON.parse(await read(join(root, path))),
		);
	}
	for (const path of [
		"",
		"extra.json",
		"webmcp.js",
		"links.json",
		"../package.json",
		"%2e%2e%2fextra.json",
	])
		assert.equal((await fetch(base + "/" + path)).status, 404);
	const pricing = join(root, "pricing.json");
	const valid = await read(pricing);
	await writeFile(pricing, "{}");
	await assert.rejects(servePeer(root, t));
	assert.deepEqual(
		await (await fetch(base + "/pricing.json")).json(),
		JSON.parse(valid),
	);
	await rm(pricing);
	await writeFile(join(dir, "other"), valid);
	await symlink(join(dir, "other"), pricing);
	await assert.rejects(servePeer(root, t));
});
test("the screenshot command produces a local gallery outside the checkout", async (t) => {
	const out = execFileSync(process.execPath, ["scripts/screenshots.mjs"], {
		encoding: "utf8",
		timeout: 15000,
	}).trim();
	const index = fileURLToPath(out);
	const dir = join(index, "..");
	assert.ok(relative(process.cwd(), dir).startsWith(".."));
	assert.match(relative(tmpdir(), dir), /^zerocut-[\w-]+$/);
	t.after(() => rm(dir, { recursive: true, force: true }));
	const browser = await chromium.launch();
	t.after(() => browser.close());
	const p = await browser.newPage();
	await p.goto(out);
	const widths = await p
		.locator("img")
		.evaluateAll((imgs) =>
			imgs.map((i) => i.naturalWidth).sort((a, b) => a - b),
		);
	assert.deepEqual(widths, [390, 768, 1280]);
	assert.equal((await readdir(dir)).length, 4);
});
