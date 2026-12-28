import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { serve } from "../scripts/server.mjs";
import * as ledger from "../src/core/ledger.ts";
import { nightOut, diff } from "../src/core/mandate.ts";
const { comparison, platformFee } = ledger;
test("the illustrative fee is independent of rejected quotes across limits and custom baskets", () => {
	assert.equal(platformFee, 2000);
	for (const cap of [4500, 6000, 8000])
		for (const cancellation of ["free", "optional"])
			for (const distance of [250, 500, 1000])
				for (const [dinner, second, walk] of [
					[
						3800,
						cancellation === "free" ? 1400 : 1200,
						cancellation === "free" ? 320 : 160,
					],
					[3800, 1377, 0],
					[1949, 1400, 320],
				]) {
					const b = comparison(dinner, second);
					const basket = dinner + second;
					assert.equal(b.legacy.total - platformFee, basket);
					assert.equal(b.direct.total, basket);
					assert.equal(
						b.legacy.commission,
						Math.floor((basket * 28 + 50) / 100),
					);
					assert.equal(b.direct.net - b.legacy.net, b.legacy.commission);
					assert.equal(b.legacy.fee, platformFee);
					assert.equal(b.direct.fee, 0);
					const plan = {
						...nightOut(1800000000),
						items: ["dinner", "service"],
						cancellation,
						cap,
						maxDistanceMeters: distance,
					};
					const issues = diff(
						plan,
						{
							restaurant: "dinner",
							node: "shop",
							items: plan.items,
							starts: plan.starts,
							ends: plan.ends,
							currency: "USD",
							dinner,
							service: second,
							total: b.direct.total,
							fee: b.direct.fee,
							distanceMeters: walk,
							cancellation: cancellation === "free" ? "free" : "none",
							validFrom: 1800000000,
							validUntil: 1800000060,
						},
						1800000000,
					);
					assert.equal(
						issues.some((v) => v.rule === "BUDGET"),
						basket >= cap,
					);
					assert.equal(
						issues.some((v) => v.rule === "DISTANCE"),
						walk > distance,
					);
					assert.equal(issues.length === 0, basket < cap && walk <= distance);
				}
});
for (const width of [390, 1280])
	test(
		"rejected price evidence is independent of the matched basket at " + width,
		async (t) => {
			const origin = await serve(t),
				b = await chromium.launch();
			t.after(() => b.close());
			const p = await b.newPage({
				viewport: { width, height: 844 },
				reducedMotion: "reduce",
			});
			p.setDefaultTimeout(4000);
			await p.route("**/arena.network.json", async (r) => {
				const data = await (await r.fetch()).json();
				data.metadata.merchant.fee = 1789;
				await r.fulfill({ json: data });
			});
			await p.goto(origin);
			for (const optional of [false, true]) {
				if (optional) await p.selectOption("#cancel", "optional");
				await p.click("#run");
				await p.waitForSelector("#receipt:enabled");
				const text = await p.innerText("body");
				assert.match(text, /illustrative comparison/i);
				assert.doesNotMatch(text, /Harbor\s+Lot/i);
				const record = await p.innerText("#record");
				for (const word of [
					"Central Press",
					"$38.00",
					"$14.00",
					"$17.89",
					"$69.89",
					"Non-refundable",
				])
					assert.ok(record.includes(word), word);
				assert.match(await p.innerText("#legacy"), /\$20\.00/);
				assert.match(
					await p.innerText("#legacy"),
					optional ? /\$70\.00/ : /\$72\.00/,
				);
				assert.match(
					await p.innerText("#direct"),
					optional ? /\$50\.00/ : /\$52\.00/,
				);
				assert.match(await p.innerText(".benefit"), /buyer.*fee/i);
				assert.match(await p.innerText(".benefit"), /merchant.*commission/i);
			}
		},
	);

test("illustrative fees are editable without changing signed receipts, booking or rejected offers", async (t) => {
	const origin = await serve(t, { production: true });
	const b = await chromium.launch();
	t.after(() => b.close());
	const p = await b.newPage({
		viewport: { width: 390, height: 844 },
		reducedMotion: "reduce",
	});
	p.setDefaultTimeout(4000);
	await p.goto(origin);
	await p.click("#run");
	await p.waitForSelector("#receipt:enabled");
	async function proof(id) {
		await p.click("#" + id);
		const s = await p.textContent("#payload");
		await p.keyboard.press("Escape");
		return s;
	}
	const ids = ["receipt", "mandate", "conflict", "frames"];
	const evidence = [];
	for (const id of ids) evidence.push(await proof(id));
	const direct = await p.innerText("#direct");
	await p.click("#assumptions summary");
	for (const [rate, fee, total, commission] of [
		["0", "0", "52.00", "0.00"],
		["10", "500", "57.00", "5.20"],
		["35", "1000", "62.00", "18.20"],
	]) {
		await p.selectOption("#rate", rate);
		await p.selectOption("#buyerFee", fee);
		assert.equal(await p.innerText("#direct"), direct);
		const legacy = await p.innerText("#legacy");
		assert.ok(
			legacy.includes(total) &&
				legacy.includes(commission) &&
				legacy.includes(rate + "%"),
			legacy,
		);
		assert.ok((await p.innerText(".benefit")).includes(commission));
		assert.ok(
			(await p.innerText(".benefit")).includes(
				"$" + (Number(fee) / 100).toFixed(2),
			),
		);
		assert.ok((await p.innerText("#breakdown")).includes("$20.00"));
	}
	await p.click("#defaultFees");
	assert.equal(await p.inputValue("#rate"), "28");
	assert.equal(await p.inputValue("#buyerFee"), "2000");
	for (const [i, id] of ids.entries())
		assert.equal(await proof(id), evidence[i]);
	assert.ok(
		await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
	);
	for (const n of [-1, 33.5, 101, NaN])
		assert.throws(() => comparison(100, 100, 0, n));
	assert.equal(comparison(101, 4, 500, 10).legacy.commission, 11);
});

test("the receipt explains the merchant benefit and offers a local change rehearsal without auto-approval", async (t) => {
	const origin = await serve(t, { production: true }),
		b = await chromium.launch();
	t.after(() => b.close());
	const p = await b.newPage({ reducedMotion: "reduce" });
	p.setDefaultTimeout(4500);
	await p.goto(origin);
	assert.match(await p.innerText(".intro"), /0%/);
	assert.match(await p.innerText(".intro"), /agent/i);
	await p.click("#run");
	await p.waitForSelector("#receipt:enabled");
	await p.click("#testChange");
	await p.waitForSelector("#approval[open]");
	assert.equal(await p.inputValue("#change"), "price");
	assert.match(await p.innerText("#proposal"), /52\.00/);
	assert.ok(await p.isDisabled("#receipt"));
	await p.click("#declineBooking");
	await p.waitForSelector("#run:enabled");
	assert.ok(await p.isDisabled("#receipt"));
	assert.ok(!(await p.isVisible(".benefit")));
	await p.click("#run");
	await p.waitForSelector("#receipt:enabled");
	assert.match(await p.innerText("#direct"), /52\.00/);
});
