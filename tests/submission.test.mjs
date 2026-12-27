import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import test from "node:test";
import { serve } from "../scripts/server.mjs";
test("the short film covers both refusal and consent plus the independent studio", async () => {
	const script = await readFile("docs/demo-script.md", "utf8"),
		list = await readFile("docs/submission-checklist.md", "utf8");
	for (const word of [
		"Try example",
		"Dinner only",
		"$38.00",
		"Oak & Pine",
		"Pair with dinner",
		"Connect merchant",
		"$51.75",
		"$14.56",
		"$20",
		"$45",
		"0:00",
		"1:50",
	])
		assert.ok(script.includes(word), word);
	for (const word of [
		"YouTube",
		"two minutes",
		"entrant",
		"screenshots",
		"Devpost",
		"zerocut-init",
	])
		assert.ok(list.includes(word), word);
});
test("a fresh judge can reproduce the paired refusal and the single-item retry offline", async (t) => {
	const origin = await serve(t, { production: true }),
		browser = await chromium.launch();
	t.after(() => browser.close());
	const p = await browser.newPage({
		viewport: { width: 1328, height: 952 },
		reducedMotion: "reduce",
	});
	const errors = [];
	p.setDefaultTimeout(5000);
	await p.route("**/*", (r) => {
		if (new URL(r.request().url()).origin === origin) return r.continue();
		errors.push("external");
		return r.abort();
	});
	p.on("pageerror", (e) => errors.push(e.message));
	p.on("console", (m) => {
		if (m.type() === "error") errors.push(m.text());
	});
	await p.goto(origin);
	await p.click("#run");
	await p.waitForSelector("#receipt:enabled");
	await p.click("#stamp");
	assert.match(await p.innerText("#plain"), /Non-refundable/);
	await p.keyboard.press("Escape");
	await p.click("#seal");
	assert.match(await p.innerText("#plain"), /51\.99/);
	await p.keyboard.press("Escape");
	await p.selectOption("#cap", "4500");
	await p.click("#run");
	await p.waitForSelector("#problem:visible");
	assert.match(await p.innerText("#problem"), /\$0\.00/);
	await p.click("#tryExample");
	await p.click("#send");
	await p.click("#declineBooking");
	await p.waitForSelector("#send:enabled");
	assert.ok(await p.isDisabled("#receipt"));
	await p.fill("#request", "Dinner only tomorrow at 7 pm under $45");
	await p.click("#send");
	await p.click("#confirmBooking");
	await p.waitForSelector("#receipt:enabled");
	assert.match(await p.innerText("#direct"), /\$38\.00/);
	assert.doesNotMatch(await p.innerText("#direct"), /workshop/i);
	assert.deepEqual(errors, []);
});
