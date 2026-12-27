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
