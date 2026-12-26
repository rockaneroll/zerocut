import test from "node:test";
import assert from "node:assert/strict";
import { nightOut } from "../src/core/mandate.ts";
import { chromium } from "playwright";
import { serve } from "../scripts/server.mjs";

test("a morning request books tonight at seven and a late request never backdates", () => {
	for (const hour of [0, 8, 16, 19, 21, 23]) {
		const now = new Date(2027, 0, 4, hour, 15).getTime() / 1000;
		const plan = nightOut(now);
		assert.ok(plan.starts > now);
		assert.equal(plan.ends - plan.starts, 10800);
		assert.equal(new Date(plan.starts * 1000).getDate(), 4);
		if (hour < 19)
			assert.equal(plan.starts, new Date(2027, 0, 4, 19).getTime() / 1000);
	}
});
test("the inspector shows the actual local time window signed by the holder", async (t) => {
	const origin = await serve(t);
	const browser = await chromium.launch();
	t.after(() => browser.close());
	const p = await browser.newPage({
		timezoneId: "America/New_York",
		reducedMotion: "reduce",
	});
	await p.clock.setFixedTime(new Date("2027-01-04T13:00:00Z"));
	await p.goto(origin);
	await p.click("#run");
	await p.locator("#receipt:enabled").waitFor();
	await p.click("#mandate");
	const constraints = JSON.parse(await p.locator("#detail pre").innerText())
		.claims.constraints[0];
	assert.equal(constraints.starts, Date.parse("2027-01-05T00:00:00Z") / 1000);
	const text = await p.locator("#detailSummary").innerText();
	assert.match(text, /7:00\s*PM/);
	assert.match(text, /10:00\s*PM/);
});

test("late starts preserve at least one minute even at display precision", () => {
	const now = new Date(2027, 0, 4, 22, 42, 36).getTime() / 1000;
	const { starts, ends } = nightOut(now);
	assert.ok(starts - now >= 60);
	assert.equal(starts % 60, 0);
	assert.equal(ends % 60, 0);
});
test("integer clock truncation cannot shorten the authorization minute", () => {
	const wall = new Date(2027, 0, 4, 22, 42, 0, 999).getTime() / 1000;
	assert.ok(nightOut(Math.floor(wall)).starts - wall >= 60);
});
