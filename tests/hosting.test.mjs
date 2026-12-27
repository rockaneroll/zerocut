import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { serve } from "../scripts/server.mjs";
const read = (path) => readFile(path, "utf8");

test("the production server delivers the complete static policy on every asset type", async (t) => {
	const origin = await serve(t, { production: true });
	const lines = (await read("dist/_headers"))
		.trim()
		.split("\n")
		.map((s) => s.trim());
	const expected =
		"default-src 'none'; base-uri 'none'; object-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; form-action 'self'; frame-ancestors 'self' http://127.0.0.1:4174; connect-src 'self' https://api.openai.com https://api.anthropic.com https://openrouter.ai http://127.0.0.1:4174";
	assert.deepEqual(lines, [
		"/*",
		"Access-Control-Allow-Origin: *",
		"Content-Security-Policy: " + expected,
		"X-Content-Type-Options: nosniff",
		"Referrer-Policy: no-referrer",
	]);
	for (const [path, mime] of [
		["/", "text/html"],
		["/agent-manifest.json", "application/json"],
		["/dowhat.network.json", "application/json"],
		["/main.js", "text/javascript"],
		["/print.svg", "image/svg+xml"],
		["/style.css", "text/css"],
	]) {
		const res = await fetch(origin + path);
		assert.equal(res.status, 200);
		assert.equal(res.headers.get("access-control-allow-origin"), "*");
		assert.equal(res.headers.get("content-type").split(";")[0], mime);
		assert.equal(res.headers.get("content-security-policy"), expected);
		assert.equal(res.headers.get("x-content-type-options"), "nosniff");
		assert.equal(res.headers.get("referrer-policy"), "no-referrer");
	}
});
test("the production policy allows the demo and configured routers but blocks other destinations", async (t) => {
	const origin = await serve(t, { production: true });
	const b = await chromium.launch();
	t.after(() => b.close());
	const p = await b.newPage({ reducedMotion: "reduce" });
	const allowed = [
		"https://api.openai.com",
		"https://api.anthropic.com",
		"https://openrouter.ai",
	];
	const external = [],
		errors = [];
	p.setDefaultTimeout(5000);
	p.on("pageerror", (e) => errors.push(e.message));
	p.on("console", (m) => {
		if (m.type() === "error") errors.push(m.text());
	});
	await p.route("**/*", (r) => {
		const u = new URL(r.request().url());
		if (u.origin === origin) return r.continue();
		external.push(u.origin);
		return r.fulfill({
			json: { ok: true },
			headers: { "Access-Control-Allow-Origin": "*" },
		});
	});
	await p.goto(origin);
	await p.click("#run");
	await p.waitForSelector("#receipt:enabled");
	assert.deepEqual(external, []);
	for (const host of allowed)
		assert.ok(
			await p.evaluate(async (h) => (await fetch(h + "/v1/")).ok, host),
		);
	assert.deepEqual(errors, []);
	assert.equal(
		await p.evaluate(async () => {
			try {
				await fetch("https://unexpected.invalid/check");
				return true;
			} catch {
				return false;
			}
		}),
		false,
	);
	assert.deepEqual(external, allowed);
	assert.ok(errors.some((e) => /content security policy/i.test(e)));
});
test("preflight stops when the official checker is missing and never treats absence as a pass", async (t) => {
	const empty = await mkdtemp(join(tmpdir(), "empty-checker-"));
	t.after(() => rm(empty, { recursive: true, force: true }));
	const r = spawnSync(process.execPath, ["scripts/preflight.mjs"], {
		env: { PATH: process.env.PATH, AGENTIC_WEB_DIR: empty },
		encoding: "utf8",
		timeout: 4000,
	});
	assert.equal(r.status, 1);
	assert.match(r.stderr, /official checker/i);
	assert.doesNotMatch(r.stdout, /Result: PASS/);
});
test("the submission checklist and walkthrough match the tested browser paths", async () => {
	const docs = await read("docs/submission-checklist.md");
	for (const phrase of [
		"HTTPS",
		"Devpost",
		"screenshots",
		"video",
		"public",
		"npm run preflight",
		"--local-site",
	])
		assert.ok(docs.includes(phrase), phrase);
	const pkg = JSON.parse(await read("package.json"));
	assert.equal(
		pkg.scripts.preflight,
		"npm run check && node scripts/preflight.mjs",
	);
	for (const file of [
		"README.md",
		"docs/architecture.md",
		"docs/demo-script.md",
	]) {
		const text = await read(file);
		assert.match(text, /concierge/i);
		assert.match(text, /confirm/i);
		assert.match(text, /no key|zero-key|without a key/i);
	}
});
