import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { serve } from "../scripts/server.mjs";
import { comparison } from "../src/core/ledger.ts";
import { nightOut, verifyMandate } from "../src/core/mandate.ts";
import { session } from "../src/core/settlement.ts";

test("equal carts keep the service commission separate from the customer fee", () => {
	for (let price = 1; price < 28000; price += 31) {
		const bill = comparison(3800, price, 2000);
		const subtotal = 3800 + price;
		assert.equal(bill.subtotal, subtotal);
		assert.equal(bill.legacy.total, subtotal + 2000);
		assert.equal(
			bill.legacy.commission,
			Math.floor((subtotal * 28 + 50) / 100),
		);
		assert.equal(bill.legacy.net, subtotal - bill.legacy.commission);
		assert.equal(bill.direct.total, bill.direct.net);
		assert.equal(bill.direct.total, subtotal);
		assert.equal(bill.direct.commission, 0);
	}
	for (const bad of [NaN, -1, 1.5, Infinity, Number.MAX_SAFE_INTEGER])
		assert.throws(() => comparison(3800, bad, 2000));
});

test("every control combination is bound by a fresh verified mandate", async () => {
	const now = 1800000000;
	const s = await session(() => now);
	const ids = new Set();
	for (const cap of [4500, 6000, 8000])
		for (const cancellation of ["free", "optional"])
			for (const maxDistanceMeters of [250, 500, 1000]) {
				const plan = {
					...nightOut(now),
					items: ["dinner", "service"],
					cap,
					cancellation,
					maxDistanceMeters,
				};
				const m = await s.compile(plan);
				assert.equal(await verifyMandate(s.holder, m), true);
				ids.add(m.claims.jti);
				m.claims.constraints[0].maxDistanceMeters += 1;
				assert.equal(await verifyMandate(s.holder, m), false);
			}
	assert.equal(ids.size, 18);
});
test("live controls change signed routing and receipt math for all 18 baskets", async (t) => {
	const origin = await serve(t);
	const b = await chromium.launch();
	t.after(() => b.close());
	const p = await b.newPage({ reducedMotion: "reduce" });
	p.setDefaultTimeout(4000);
	await p.goto(origin);
	assert.equal(
		(await p.innerText("#demo h1")).replace(/\s+/g, " "),
		"One night. Zero surprises.",
	);
	assert.ok(await p.isVisible(".intro #activity"));
	assert.match(await p.innerText(".intro #activity"), /print/i);
	assert.match(await p.innerText("#demo"), /illustrative/i);
	const ids = new Set();
	for (const cap of [4500, 6000, 8000])
		for (const cancellation of ["free", "optional"])
			for (const distance of [250, 500, 1000]) {
				await p.selectOption("#cap", String(cap));
				await p.selectOption("#cancel", cancellation);
				await p.selectOption("#distance", String(distance));
				assert.equal(
					await p.innerText("#plan"),
					"Dinner and a botanical print workshop under $" + cap / 100 + ".",
				);
				assert.equal(await p.isDisabled("#receipt"), true);
				await p.click("#run");
				await p.waitForSelector("#run:enabled");
				const inspect = async (id) => {
					await p.click("#" + id);
					const data = JSON.parse(await p.innerText("#detail pre"));
					await p.keyboard.press("Escape");
					return data;
				};
				const m = await inspect("mandate");
				ids.add(m.claims.jti);
				const plan = m.claims.constraints[0];
				assert.deepEqual(
					[plan.cap, plan.cancellation, plan.maxDistanceMeters, plan.items],
					[cap, cancellation, distance, ["dinner", "service"]],
				);
				const blocked =
					cap === 4500 || (distance === 250 && cancellation === "free");
				assert.equal(await p.isDisabled("#receipt"), blocked);
				if (blocked) {
					assert.match(await p.innerText("#problem"), /\$0\.00/);
					assert.equal(await p.isVisible(".benefit"), false);
					assert.doesNotMatch(
						JSON.stringify(await inspect("frames")),
						/PAYMENT-SIGNATURE|PAYMENT-RESPONSE/,
					);
					assert.ok(
						(await inspect("conflict")).violations.some(
							(v) => v.rule === (cap === 4500 ? "BUDGET" : "DISTANCE"),
						),
					);
					continue;
				}
				const subtotal = cancellation === "free" ? 5200 : 5000;
				const bill = comparison(3800, subtotal - 3800, 2000);
				const money = (n) => "$" + (n / 100).toFixed(2);
				for (const id of ["legacy", "direct"]) {
					const text = await p.innerText("#" + id);
					for (const amount of [
						3800,
						subtotal - 3800,
						bill[id].total,
						bill[id].commission,
						bill[id].net,
					])
						assert.ok(text.includes(money(amount)), text);
				}
				const receipt = await inspect("receipt");
				assert.equal(
					receipt.receipts.reduce((n, r) => n + r.claims.cents, 0),
					subtotal,
				);
				assert.ok(
					receipt.receipts.every((r) => r.claims.mandate === m.claims.jti),
				);
				assert.ok(
					(await inspect("conflict")).violations.some(
						(v) => v.rule === "SURGE",
					),
				);
			}
	assert.equal(ids.size, 18);
});
test("matching both sides includes the imported price even with fractional commission cents", async (t) => {
	const origin = await serve(t),
		b = await chromium.launch();
	t.after(() => b.close());
	const p = await b.newPage({ reducedMotion: "reduce" });
	await p.goto(origin);
	await p.click("#builderTab");
	await p.fill("#business", "Print Club");
	await p.selectOption("#category", "service");
	await p.fill("#price", "13.77");
	await p.click("#useKit");
	await p.click("#run");
	await p.waitForSelector("#receipt:enabled");
	for (const id of ["legacy", "direct"]) {
		const text = await p.innerText("#" + id);
		assert.match(text, /13\.77/);
		assert.match(text, /Print Club/);
	}
	assert.match(await p.innerText("#legacy"), /71\.77/);
	assert.match(await p.innerText("#direct"), /51\.77/);
	assert.match(await p.innerText(".benefit"), /14\.50/);
});

test("a signed control preview is used by the next checkout without silent replacement", async (t) => {
	const origin = await serve(t),
		b = await chromium.launch();
	t.after(() => b.close());
	const p = await b.newPage({ reducedMotion: "reduce" });
	await p.goto(origin);
	await p.selectOption("#cap", "8000");
	await p.click("#mandate");
	const before = JSON.parse(await p.innerText("#detail pre"));
	await p.keyboard.press("Escape");
	await p.click("#run");
	await p.locator("#receipt:enabled").waitFor();
	await p.click("#receipt");
	const after = JSON.parse(await p.innerText("#detail pre"));
	assert.equal(before.claims.constraints[0].cap, 8000);
	assert.ok(
		after.receipts.every((r) => r.claims.mandate === before.claims.jti),
	);
});
