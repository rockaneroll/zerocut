import test from "node:test";
import assert from "node:assert/strict";
import { session, verifyReceipt } from "../src/core/settlement.ts";
import { diff, nightOut, verifyMandate } from "../src/core/mandate.ts";

const now = 1800000000;
const plan = nightOut(now);
const terms = {
	dinner: 3800,
	parking: 1400,
	fee: 0,
	total: 5200,
	currency: "USD",
	node: "harbor",
	restaurant: "ember",
	items: ["dinner", "parking"],
	cancellation: "free",
	starts: plan.starts,
	ends: plan.ends,
	validFrom: now,
	validUntil: now + 60,
	distanceMeters: 200,
};
async function setup(clock = () => now) {
	const s = await session(clock);
	const m = await s.compile(plan);
	return { s, m, q: await s.offer(m, terms) };
}
test("open mandate binds the delegated identity and constraints to the holder", async () => {
	const { s, m } = await setup();
	assert.equal(await verifyMandate(s.holder, m), true);
	assert.equal(m.claims.kya.id, "dowhat");
	assert.ok(m.claims.kya.score >= 90);
	for (const patch of [
		{ exp: now + 999 },
		{ kya: { id: "other", score: 100 } },
		{ constraints: [] },
	]) {
		assert.equal(
			await verifyMandate(s.holder, {
				...m,
				claims: { ...m.claims, ...patch },
			}),
			false,
		);
	}
	assert.equal(await verifyMandate((await session()).holder, m), false);
	for (const patch of [
		{ cap: 0 },
		{ cap: NaN },
		{ ends: plan.starts },
		{ items: [] },
		{ cancellation: "" },
		{ starts: now - 1 },
	]) {
		await assert.rejects(s.compile({ ...plan, ...patch }));
	}
});
test("402 frames carry bound signed offer, micro-quote credit and verifiable booking", async () => {
	const { s, m, q } = await setup();
	assert.equal(q.status, 402);
	assert.equal(q.body.x402Version, 2);
	assert.equal(q.body.extensions["offer-receipt"].info.offers[0].format, "jws");
	const result = await s.submit(m, q);
	assert.equal(result.ok, true);
	assert.equal(s.spent, 5200);
	assert.deepEqual(
		result.frames.map((f) => f.header),
		Array(2)
			.fill(["PAYMENT-REQUIRED", "PAYMENT-SIGNATURE", "PAYMENT-RESPONSE"])
			.flat(),
	);
	for (const frame of result.frames) assert.ok(JSON.parse(atob(frame.value)));
	assert.deepEqual(
		result.receipts.map((r) => r.claims.cents),
		[1, 5199],
	);
	for (const r of result.receipts) {
		assert.equal(await verifyReceipt(s.node, r, m.claims.jti), true);
		assert.equal(await verifyReceipt(s.node, r, "other"), false);
		assert.equal(
			await verifyReceipt(
				s.node,
				{ ...r, claims: { ...r.claims, cents: 5 } },
				m.claims.jti,
			),
			false,
		);
		assert.equal(
			await verifyReceipt(
				s.node,
				{ ...r, signature: r.signature.slice(1) },
				m.claims.jti,
			),
			false,
		);
	}
});
test("unacceptable quotes decline explicitly before authorizing any amount", async () => {
	const { s, m } = await setup();
	for (const [patch, rule] of [
		[{ fee: 2000, total: 7200 }, "SURGE"],
		[{ cancellation: "none" }, "CANCELLATION"],
		[{ validUntil: now }, "EXPIRED"],
		[{ validFrom: now + 1 }, "WINDOW"],
		[{ ends: terms.ends + 1 }, "WINDOW"],
		[{ parking: 2201, total: 6001 }, "BUDGET"],
		[{ items: ["dinner", "ride"] }, "ITEMS"],
		[{ total: 5201 }, "PRICE"],
		[{ currency: "EUR" }, "CURRENCY"],
		[{ distanceMeters: 1000 }, "DISTANCE"],
	]) {
		const result = await s.submit(m, await s.offer(m, { ...terms, ...patch }));
		assert.equal(result.ok, false);
		assert.ok(
			result.conflict.violations.some(
				(v) => v.rule === rule && "observed" in v && "expected" in v,
			),
			rule,
		);
		assert.equal(s.spent, 0);
		assert.equal(result.frames.length, 1);
	}
});
test("integer pricing properties, strict cap and malformed values fail closed", () => {
	for (let p = 1; p <= 5000; p += 7) {
		const q = { ...terms, parking: p, total: 3800 + p };
		assert.equal(diff(plan, q, now).length === 0, q.total < 6000);
		assert.ok(diff(plan, { ...q, fee: 1, total: q.total + 1 }, now).length);
	}
	for (const bad of [
		null,
		{},
		{ ...terms, total: NaN },
		{ ...terms, parking: -1 },
		{ ...terms, fee: 0.01 },
		{ ...terms, validUntil: null },
		{ ...terms, serviceCharge: 1 },
	]) {
		assert.ok(diff(plan, bad, now).length);
	}
});
test("offer tampering, expired mandate, replay and cross-session requests are refused", async () => {
	let at = now;
	const { s, m, q } = await setup(() => at);
	for (const mutate of [
		(o) => o.terms.total++,
		(o) => (o.body.accepts[0].amount = "0"),
		(o) => (o.body.resource.url = "other"),
		(o) =>
			(o.body.extensions["offer-receipt"].info.offers[0].signature = "invalid"),
	]) {
		const copy = structuredClone(q);
		mutate(copy);
		assert.equal((await s.submit(m, copy)).ok, false);
	}
	assert.equal((await s.submit(m, null)).ok, false);
	assert.equal((await s.submit(await s.compile(plan), q)).ok, false);
	assert.equal((await (await session(() => now)).submit(m, q)).ok, false);
	at = m.claims.exp;
	assert.equal((await s.submit(m, q)).ok, false);
	assert.equal(s.spent, 0);
});
test("concurrent double submit settles once, with immutable input snapshot", async () => {
	const { s, m, q } = await setup();
	const first = s.submit(m, q);
	const second = s.submit(m, q);
	q.terms.total = 1;
	const both = await Promise.all([first, second]);
	assert.deepEqual(
		both.map((r) => r.ok),
		[true, false],
	);
	assert.equal(both[1].conflict.violations[0].rule, "DUPLICATE");
	assert.equal((await s.submit(m, await s.offer(m, terms))).ok, false);
	assert.equal(s.spent, 5200);
});
test("a failed second leg rolls back all staged balances and releases the lock", async () => {
	const { s, m, q } = await setup();
	const result = await s.submit(m, q, (stage) => {
		if (stage === "booking") throw Error("Unavailable");
	});
	assert.equal(result.ok, false);
	assert.equal(s.spent, 0);
	assert.equal((await s.submit(m, q)).ok, true);
	assert.equal(s.spent, 5200);
});

test("a new signed offer below budget cannot silently replace the signed studio selection", async () => {
	const { authorize } = await import("../src/runtime.ts");
	const { studio } = await import("../src/peer.ts");
	const { s, plan, mandate } = await authorize(undefined, studio);
	const now = Math.floor(Date.now() / 1000);
	const quote = {
		restaurant: "ember",
		node: studio.id,
		dinner: 3800,
		service: 1375,
		fee: 0,
		total: 5175,
		currency: "USD",
		starts: plan.starts,
		ends: plan.ends,
		items: plan.items,
		cancellation: "free",
		validFrom: now,
		validUntil: now + 60,
		distanceMeters: 180,
	};
	for (const patch of [
		{ node: "other" },
		{ service: 1475, total: 5275 },
		{ distanceMeters: 179 },
		{ cancellation: "none" },
	]) {
		const result = await s.submit(
			mandate,
			await s.offer(mandate, { ...quote, ...patch }),
		);
		assert.equal(result.ok, false);
		assert.equal(s.spent, 0);
	}
	assert.ok((await s.submit(mandate, await s.offer(mandate, quote))).ok);
	assert.equal(s.spent, 5175);
	const { kit } = await import("../src/builder.ts");
	const { merchantQuote } = await import("../src/peer.ts");
	for (const distance of ["", "0", "-1", "2.5", "abc", "100001"])
		assert.throws(() =>
			kit({
				name: "Pine",
				category: "service",
				price: "13",
				cancellation: "free",
				distance,
			}),
		);
	const output = kit({
		name: "Pine",
		category: "service",
		price: "13",
		cancellation: "free",
		distance: "301",
	});
	const read = async (file) => JSON.parse(output[file]);
	assert.equal((await merchantQuote(read)).distanceMeters, 301);
	const network = await read("shop_pine.network.json");
	network.metadata.merchant.distanceMeters = 0;
	output["shop_pine.network.json"] = JSON.stringify(network);
	await assert.rejects(merchantQuote(read));
});
