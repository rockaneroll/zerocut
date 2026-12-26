import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { serve } from "../scripts/server.mjs";

test("settlement reveals both totals, the rejection and the verified seal without manual scrolling", async (t) => {
	const origin = await serve(t);
	const browser = await chromium.launch();
	t.after(() => browser.close());
	for (const width of [390, 768, 1280]) {
		const p = await browser.newPage({
			viewport: { width, height: 800 },
			reducedMotion: "reduce",
		});
		p.setDefaultTimeout(4000);
		await p.goto(origin);
		await p.click("#run");
		await p.locator("#receipt:enabled").waitFor();
		for (const selector of [
			"#direct .total",
			"#legacy .total",
			"#stamp",
			"#seal",
		]) {
			assert.ok(
				await p.locator(selector).evaluate((el) => {
					const { top, bottom, height } = el.getBoundingClientRect();
					return height > 0 && top >= 0 && bottom <= innerHeight;
				}),
				width + " " + selector,
			);
		}
		await p.close();
	}
});

test("large merchant previews keep cents intact and both receipts aligned", async (t) => {
	const origin = await serve(t);
	const b = await chromium.launch();
	t.after(() => b.close());
	const p = await b.newPage({
		viewport: { width: 390, height: 844 },
		reducedMotion: "reduce",
	});
	p.setDefaultTimeout(4000);
	await p.goto(origin);
	for (const price of ["99970", "999999.99"]) {
		await p.click("#builderTab");
		await p.fill("#business", "Oak & Pine");
		await p.fill("#price", price);
		await p.click("#useKit");
		await p.waitForSelector("#run:enabled");
		const boxes = await p
			.locator(".total dd, .net dd:last-child")
			.evaluateAll((nodes) =>
				nodes.map((n) => {
					const range = document.createRange();
					range.selectNodeContents(n);
					return [
						range.getClientRects().length,
						n.getBoundingClientRect().top,
						n.textContent,
					];
				}),
			);
		assert.equal(boxes.length, 4);
		for (const [lines, , amount] of boxes) {
			assert.match(amount, /^\$\d+\.\d\d$/);
			assert.equal(lines, 1, amount);
		}
		assert.equal(boxes[0][1], boxes[2][1]);
		assert.equal(boxes[1][1], boxes[3][1]);
	}
});

test("a declined parking quote keeps its category and clears unconfirmed totals", async (t) => {
	const origin = await serve(t);
	const b = await chromium.launch();
	t.after(() => b.close());
	const p = await b.newPage({
		viewport: { width: 390, height: 844 },
		reducedMotion: "reduce",
	});
	p.setDefaultTimeout(4000);
	await p.goto(origin);
	await p.click("#builderTab");
	await p.fill("#business", "Oak & Pine");
	await p.selectOption("#category", "parking");
	await p.fill("#price", "28");
	await p.click("#useKit");
	await p.click("#run");
	await p.locator("#problem:visible").waitFor();
	assert.deepEqual(
		await p.locator(".lines dt:nth-of-type(2)").allTextContents(),
		["Parking", "Parking"],
	);
	assert.deepEqual(await p.locator(".total dd").allTextContents(), ["—", "—"]);
	assert.equal(await p.isVisible("#seal"), false);
});
