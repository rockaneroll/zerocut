import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { serve } from "../scripts/server.mjs";
import { validateManifest, validateNetwork } from "../src/discovery.ts";

const read = async (path) =>
	JSON.parse(await readFile("public/" + path, "utf8"));
test("portable site exposes a closed, bounded graph with four exact networks", async () => {
	const site = await read("agent-manifest.json");
	assert.equal(validateManifest(site).networks.length, 4);
	for (const change of [
		(m) => (m.networks = []),
		(m) => m.networks.push(m.networks[0]),
		(m) => (m.networks[0].hocon = "https://example.org/foreign.json"),
		(m) => (m.llm_router.key = "no"),
		(m) => (m.peer_policy.mode = "open"),
	]) {
		const copy = structuredClone(site);
		change(copy);
		assert.throws(() => validateManifest(copy));
	}
	for (const ref of site.networks) {
		const net = await read(ref.hocon);
		validateNetwork(ref, net);
		for (const change of [
			(n) => (n.tools = []),
			(n) => (n.tools[0].name = "other"),
			(n) => (n.tools[0].tools = [n.tools[0].name]),
			(n) => (n.tools[0].function.parameters.type = "invalid"),
			(n) => (n.max_steps = 500),
			(n) => (n.code = "no"),
		]) {
			const copy = structuredClone(net);
			change(copy);
			assert.throws(() => validateNetwork(ref, copy));
		}
	}
});
test("browser loads local data, rejects the first lot, reroutes and verifies with no external traffic", async (t) => {
	const origin = await serve(t);
	const browser = await chromium.launch();
	t.after(() => browser.close());
	for (const native of [true, false]) {
		const page = await browser.newPage();
		const foreign = [];
		await page.route("**/*", (r) => {
			if (new URL(r.request().url()).origin === origin) return r.continue();
			foreign.push(r.request().url());
			return r.abort();
		});
		await page.addInitScript((useNative) => {
			Object.defineProperty(document, "modelContext", {
				value: useNative
					? {
							registerTool(tool) {
								window.registered = tool;
							},
						}
					: undefined,
				configurable: true,
				writable: true,
			});
		}, native);
		await page.goto(origin);
		const result = await page.evaluate(async () => {
			const { run, registeredTool } = await import("/runtime.js");
			const tool = window.registered ?? registeredTool;
			const events = [];
			const data = await run((e) => events.push(e.kind));
			const result = await tool.execute({});
			let invalid = false;
			try {
				await tool.execute({ price: 0 });
			} catch {
				invalid = true;
			}
			return {
				events,
				native: !!window.registered,
				name: tool.name,
				summary: result.content[0].text,
				invalid,
				total: data.total,
				verified: data.verified,
				violations: data.conflict.violations.map((v) => v.rule),
			};
		});
		assert.equal(result.native, native);
		assert.equal(result.name, "zerocut_night_out");
		assert.equal(result.invalid, true);
		assert.match(result.summary, /5200/);
		assert.equal(result.total, 5200);
		assert.equal(result.verified, true);
		assert.deepEqual(result.events, [
			"discovery",
			"mandate",
			"quote",
			"blocked",
			"reroute",
			"quote",
			"settled",
		]);
		for (const rule of ["SURGE", "CANCELLATION", "BUDGET"])
			assert.ok(result.violations.includes(rule));
		assert.deepEqual(foreign, []);
	}
});
test("missing or invalid catalog fails before settlement", async (t) => {
	const origin = await serve(t);
	const browser = await chromium.launch();
	t.after(() => browser.close());
	const page = await browser.newPage();
	await page.goto(origin);
	for (const body of ["{}", "not json", null]) {
		await page.route("**/agent-manifest.json", (r) =>
			body ? r.fulfill({ body }) : r.abort(),
		);
		const events = await page.evaluate(async () => {
			const { run } = await import("/runtime.js");
			const events = [];
			try {
				await run((e) => events.push(e.kind));
				events.push("unexpected");
			} catch {
				events.push("error");
			}
			return events;
		});
		assert.deepEqual(events, ["error"]);
	}
});
