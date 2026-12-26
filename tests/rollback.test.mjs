import test from "node:test";
import assert from "node:assert/strict";
import { session } from "../src/core/settlement.ts";
import { nightOut } from "../src/core/mandate.ts";

test("expiry between legs rolls back privately without a success frame", async () => {
	let now = 1800000000;
	const s = await session(() => now);
	const { starts, ends, cancellation, items, currency } = nightOut(now);
	const m = await s.compile(nightOut(now));
	const q = await s.offer(m, {
		starts,
		ends,
		cancellation,
		items,
		currency,
		dinner: 3800,
		parking: 1400,
		fee: 0,
		total: 5200,
		node: "harbor",
		restaurant: "ember",
		validFrom: now,
		validUntil: now + 60,
		distanceMeters: 100,
	});
	const result = await s.submit(m, q, () => {
		now += 60;
	});
	assert.equal(result.ok, false);
	assert.equal(s.spent, 0);
	assert.ok(
		result.frames.every((frame) => frame.header === "PAYMENT-REQUIRED"),
	);
});
