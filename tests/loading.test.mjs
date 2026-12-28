import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { serve } from "../scripts/server.mjs";

test("waiting, unavailable and ready checkout actions are visually distinct and recover", async (t) => {
	const origin = await serve(t);
	const browser = await chromium.launch();
	t.after(() => browser.close());
	for (const width of [390, 1280]) {
		const page = await browser.newPage({
			viewport: { width, height: 900 },
			reducedMotion: width === 390 ? "reduce" : "no-preference",
		});
		const run = page.locator("#run");
		const appearance = () =>
			run.evaluate((button) => ({
				label: button.innerText.trim(),
				disabled: button.disabled,
				busy: button.ariaBusy === "true",
				background: getComputedStyle(button).backgroundColor,
				animation: getComputedStyle(button, "::after").animationName,
				size: [button.offsetWidth, button.offsetHeight],
			}));
		const status = Promise.withResolvers();
		await page.route("**/status.json", (r) =>
			status.promise.then(() => r.continue()),
		);
		let waiting;
		try {
			await page.goto(origin);
			waiting = await appearance();
			assert.equal(waiting.label, "Loading…");
			assert.ok(waiting.disabled && waiting.busy);
			assert.equal(waiting.animation === "none", width === 390);
			await page.hover("#send");
			assert.equal(
				await page
					.locator("#send")
					.evaluate((e) => getComputedStyle(e).borderStyle),
				"dashed",
			);
			assert.equal(
				await page
					.locator("#tryExample")
					.evaluate((e) => getComputedStyle(e).textDecorationLine),
				"none",
			);
		} finally {
			status.resolve();
		}
		await page.locator("#run:enabled").waitFor();
		const ready = await appearance();
		assert.match(ready.label, /Run demo\s*→/);
		assert.ok(!ready.busy && !ready.disabled);
		assert.notEqual(ready.background, waiting.background);
		assert.equal(ready.animation, "none");
		assert.deepEqual(ready.size, waiting.size);

		await page.fill("#request", "Dinner only tomorrow at 7 pm under $55");
		await run.click();
		await page.locator("#approval[open]").waitFor();
		const running = await appearance();
		assert.equal(running.label, "Running…");
		assert.ok(running.busy && running.disabled);
		assert.equal(running.background, waiting.background);
		await page.click("#declineBooking");
		await page.locator("#run:enabled").waitFor();
		const restored = await appearance();
		assert.match(restored.label, /Review locally\s*→/);
		assert.equal(restored.background, ready.background);
		assert.equal(restored.busy, false);
		assert.ok(await page.isDisabled("#receipt"));

		await page.unroute("**/status.json");
		await page.route("**/status.json", (r) => r.fulfill({ status: 503 }));
		await page.reload();
		await page.getByRole("alert").waitFor();
		const failed = await appearance();
		assert.equal(failed.label, "Unavailable");
		assert.ok(failed.disabled && !failed.busy);
		assert.equal(failed.background, waiting.background);
		assert.equal(failed.animation, "none");
		assert.deepEqual(failed.size, ready.size);
		assert.match(await page.innerText("#problem"), /Reload/);
		await page.unroute("**/status.json");
		await page.reload();
		await page.locator("#run:enabled").waitFor();
		assert.deepEqual(await appearance(), ready);
		await page.close();
	}
});
