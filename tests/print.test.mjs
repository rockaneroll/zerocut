import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { serve } from "../scripts/server.mjs";

test("the ledger uses print tokens, readable numeric type and reduced motion", async () => {
	const css = await readFile("public/style.css", "utf8");
	for (const marker of [
		"light-dark(",
		"oklch(",
		"prefers-reduced-motion",
		"tabular-nums",
		"text-wrap: balance",
	])
		assert.ok(css.includes(marker), marker);
	assert.doesNotMatch(
		css,
		/#0b0d10|#bafa68|gradient\(|drop-shadow|backdrop-filter|box-shadow|text-shadow|\.neon|\.glass|\.glow|\.pulse/i,
	);
	assert.ok(
		new Set([...css.matchAll(/font-size:\s*([\d.]+rem)/g)].map((m) => m[1]))
			.size <= 5,
	);
});
async function audit(p, step) {
	const result = await p.evaluate(() => {
		const ctx = document.createElement("canvas").getContext("2d");
		function luminance(value) {
			ctx.fillStyle = value;
			ctx.fillRect(0, 0, 1, 1);
			const c = [...ctx.getImageData(0, 0, 1, 1).data]
				.map((v) => v / 255)
				.map((s) => (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4));
			return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
		}
		const failures = [];
		for (const el of document.querySelectorAll("body *")) {
			const rect = el.getBoundingClientRect();
			if (!rect.width || !rect.height) continue;
			const css = getComputedStyle(el);
			if (css.visibility === "hidden") continue;
			if (
				!el.matches("svg,input,select,textarea") &&
				![...el.childNodes].some(
					(n) => n.nodeType === 3 && n.textContent.trim(),
				)
			)
				continue;
			let bg = el;
			while (
				bg.parentElement &&
				getComputedStyle(bg).backgroundColor === "rgba(0, 0, 0, 0)"
			)
				bg = bg.parentElement;
			const b = luminance(getComputedStyle(bg).backgroundColor);
			const threshold =
				el.matches("svg") ||
				parseFloat(css.fontSize) >= 24 ||
				(Number(css.fontWeight) >= 700 && parseFloat(css.fontSize) >= 18.66)
					? 3
					: 4.5;
			const colors = [css.color];
			if (el.matches("input[placeholder]") && !el.value)
				colors.push(getComputedStyle(el, "::placeholder").color);
			for (const color of colors) {
				const f = luminance(color),
					ratio = (Math.max(f, b) + 0.05) / (Math.min(f, b) + 0.05);
				if (ratio < threshold)
					failures.push([el.id || el.tagName, color, ratio]);
			}
		}
		return {
			overflow: document.documentElement.scrollWidth - innerWidth,
			failures,
		};
	});
	assert.equal(result.overflow, 0, step);
	assert.deepEqual(result.failures, [], step);
}
for (const width of [390, 768, 1280])
	test("print checkout, builder and failure states at " + width, async (t) => {
		const origin = await serve(t);
		const b = await chromium.launch();
		t.after(() => b.close());
		const p = await b.newPage({
			viewport: { width, height: width === 390 ? 844 : 800 },
			reducedMotion: "reduce",
		});
		p.setDefaultTimeout(4000);
		const errors = [];
		p.on("console", (m) => {
			if (m.type() === "error") errors.push(m.text());
		});
		p.on("pageerror", (e) => errors.push(e.message));
		await p.route("**/*", (r) => {
			if (new URL(r.request().url()).origin === origin) return r.continue();
			errors.push("external contact");
			return r.abort();
		});
		await p.goto(origin);
		await p.locator("#run:enabled").waitFor();
		assert.equal(await p.locator("nav button").count(), 2);
		assert.equal(await p.locator("dialog[open]").count(), 0);
		assert.ok(
			await p
				.locator("#run")
				.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight),
		);
		await audit(p, "initial");
		await p.click("#run");
		await p.locator("#receipt:enabled").waitFor();
		assert.ok(await p.isVisible("#stamp"));
		assert.match(await p.innerText("#stamp"), /BLOCKED/i);
		assert.ok(await p.isVisible("#seal"));
		await audit(p, "verified");
		for (const id of [
			"identity",
			"mandate",
			"frames",
			"conflict",
			"receipt",
			"settings",
		]) {
			await p.click("#" + id);
			await audit(p, id);
			await p.keyboard.press("Escape");
		}
		await p.selectOption("#cap", "4500");
		await p.click("#run");
		await p.waitForSelector("#problem:visible");
		await audit(p, "declined");
		await p.route("**/agent-manifest.json", (r) => r.fulfill({ json: {} }));
		await p.click("#run");
		await p.waitForSelector("#run:enabled");
		await audit(p, "error");
		await p.click("#builderTab");
		await audit(p, "empty");
		await p.fill("#business", "Brook");
		await p.fill("#price", "0");
		await audit(p, "invalid");
		await p.fill("#price", "14");
		await audit(p, "valid");
		assert.deepEqual(errors, []);
	});
