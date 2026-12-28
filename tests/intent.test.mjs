import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { serve } from "../scripts/server.mjs";
import { session } from "../src/core/settlement.ts";
import { nightOut } from "../src/core/mandate.ts";

test("a dinner-only signature cannot pay for a second item or a different time", async () => {
	const now = 1800000000,
		s = await session(() => now);
	const plan = { ...nightOut(now), items: ["dinner"] };
	const m = await s.compile(plan);
	const t = {
		items: ["dinner"],
		currency: "USD",
		restaurant: "ember",
		node: "ember",
		dinner: 3800,
		fee: 0,
		total: 3800,
		starts: plan.starts,
		ends: plan.ends,
		validFrom: now,
		validUntil: now + 50,
		distanceMeters: 0,
		cancellation: "free",
	};
	for (const patch of [
		{ service: 100, total: 3900 },
		{ items: ["dinner", "service"], node: "arena", service: 100, total: 3900 },
		{ starts: plan.starts + 60 },
		{ node: "arena" },
	]) {
		const result = await s.submit(m, await s.offer(m, { ...t, ...patch }));
		assert.equal(result.ok, false);
		assert.equal(s.spent, 0);
	}
	const q = await s.offer(m, t);
	const result = await s.submit(m, q);
	assert.ok(result.ok);
	assert.deepEqual(
		result.receipts.map((r) => r.claims.cents),
		[1, 3799],
	);
	assert.equal((await s.submit(m, q)).ok, false);
	assert.equal(s.spent, 3800);
});
async function open(t, width = 390) {
	const origin = await serve(t, { production: true }),
		browser = await chromium.launch();
	t.after(() => browser.close());
	const p = await browser.newPage({
		viewport: { width, height: 844 },
		reducedMotion: "reduce",
	});
	const errors = [];
	p.setDefaultTimeout(4000);
	p.on("pageerror", (e) => errors.push(e.message));
	p.on("console", (m) => {
		if (m.type() === "error") errors.push(m.text());
	});
	await p.route("**/*", (r) => {
		if (new URL(r.request().url()).origin === origin) return r.continue();
		errors.push("external");
		return r.abort();
	});
	await p.clock.setFixedTime(
		new Date(await p.evaluate(() => new Date(2026, 11, 27, 12).getTime())),
	);
	await p.goto(origin);
	await p.waitForSelector("#send:enabled");
	t.after(() => assert.deepEqual(errors, []));
	return p;
}
async function signed(p) {
	await p.click("#mandate");
	const m = JSON.parse(await p.textContent("#payload")).claims.constraints[0];
	await p.keyboard.press("Escape");
	return m;
}
for (const width of [390, 768, 1280])
	test("review and sign tomorrow's dinner alone at " + width, async (t) => {
		const p = await open(t, width);
		const tomorrow = await p.evaluate(() => {
			const d = new Date();
			d.setDate(d.getDate() + 1);
			return d.setHours(18, 30, 0, 0) / 1000;
		});
		await p.fill(
			"#request",
			"Dinner only, no workshop, tomorrow at 6:30 pm under $55.25, within 425 m, free cancellation",
		);
		const draft = await p.innerText("#intent");
		for (const piece of [
			"Dinner only",
			"$55.25",
			"425 m",
			"6:30 PM",
			"Free cancellation",
		])
			assert.ok(draft.includes(piece), piece);
		assert.ok(await p.isDisabled("#mandate"));
		await p.click("#send");
		await p.waitForSelector("#approval[open]");
		assert.match(
			await p.innerText("#proposal"),
			/Ember Kitchen[\s\S]*\$38\.00/,
		);
		assert.doesNotMatch(await p.innerText("#proposal"), /Press|workshop/i);
		assert.ok(await p.isDisabled("#receipt"));
		await p.click("#confirmBooking");
		await p.waitForSelector("#receipt:enabled");
		const m = await signed(p);
		assert.deepEqual(m.items, ["dinner"]);
		assert.equal(m.cap, 5525);
		assert.equal(m.starts, tomorrow);
		assert.equal(m.ends - m.starts, 10800);
		assert.equal(m.maxDistanceMeters, 425);
		assert.doesNotMatch(await p.innerText("#demo h1"), /workshop/i);
		assert.ok(await p.isVisible(".intro #plan"));
		assert.match(await p.innerText("#plan"), /Dinner only under \$55\.25/);
		assert.doesNotMatch(await p.innerText("#plan"), /workshop|press/i);
		assert.match(await p.innerText("#direct"), /dinner/i);
		assert.doesNotMatch(await p.innerText("#direct"), /workshop|press/i);
		assert.match(await p.innerText("#direct"), /\$38\.00/);
		assert.match(await p.innerText("#legacy"), /\$58\.00/);
		assert.equal(await p.isVisible("#stamp"), false);
		assert.ok(
			await p.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		);
		await p.fill(
			"#request",
			"Dinner and a workshop under $55, walk up to 350 m",
		);
		await p.click("#send");
		await p.waitForSelector("#approval[open]");
		assert.match(await p.innerText("#approval"), /\$52\.00/);
		await p.click("#declineBooking");
		await p.waitForSelector("#send:enabled");
		assert.equal(await p.isVisible("#seal"), false);
		const pair = await signed(p);
		assert.deepEqual(pair.items, ["dinner", "service"]);
		assert.equal(pair.cap, 5500);
		assert.equal(pair.maxDistanceMeters, 350);
	});
test("custom strict caps, distance, unsupported and contradictory requests stop before payment", async (t) => {
	const p = await open(t);
	for (const request of [
		"Dinner only and a workshop",
		"Book a flight to Paris",
		"No dinner, workshop only",
		"Dinner tonight and tomorrow",
		"Dinner next Friday at 7pm",
		"Dinner at 29:11",
		"Dinner at 7",
		"Dinner for five",
		"Dinner over $55",
		"Dinner under $55.001",
		"Dinner under $55 and under $80",
		"Dinner without peanuts",
		"No workshop and no dinner",
		"Dinner at 17:00 and 18:00",
		"Dinner under -$55",
		"Dinner or a workshop",
		"Dinner under $0",
		"Dinner but not tomorrow",
		"Dinner and a workshop, no workshop",
	]) {
		await p.fill("#request", request);
		await p.click("#send");
		assert.match(
			await p.innerText("#reply"),
			/clarify|limit|specify|choose/i,
			request,
		);
		assert.ok(await p.isDisabled("#mandate"), request);
		assert.equal(await p.isVisible("#approval"), false);
	}
	for (const text of [
		"Dinner only under $38",
		"Dinner and a workshop under $52",
		"Dinner and a workshop within 319 m",
	]) {
		await p.fill("#request", text);
		await p.click("#send");
		await p.waitForSelector("#problem:visible");
		assert.match(await p.innerText("#problem"), /\$0\.00/);
		assert.ok(await p.isDisabled("#receipt"));
	}
	await p.fill("#request", "Book dinner tomorrow under $60");
	await p.click("#send");
	await p.waitForSelector("#approval[open]");
	assert.match(await p.innerText("#proposal"), /\$38\.00/);
	await p.click("#declineBooking");
	await p.waitForSelector("#send:enabled");
	assert.equal(
		(await signed(p)).starts,
		await p.evaluate(() => {
			const d = new Date();
			d.setDate(d.getDate() + 1);
			return d.setHours(19, 0, 0, 0) / 1000;
		}),
	);
});
test("a draft matches the visible plan, controls and item lines, and clearing it restores prior limits", async (t) => {
	const p = await open(t);
	await p.fill(
		"#request",
		"Dinner only tomorrow at 19:00 under $55.25 within 425 m",
	);
	await checkTitle(p);
	assert.match(await p.innerText("#plan"), /dinner only under \$55\.25/i);
	assert.doesNotMatch(await p.innerText("#when"), /tonight/i);
	for (const id of ["legacy", "direct"])
		assert.doesNotMatch(await p.innerText("#" + id), /workshop/i);
	assert.equal(await p.inputValue("#cap"), "5525");
	assert.equal(await p.inputValue("#distance"), "425");
	await p.fill("#request", "Dinner under $5");
	await p.fill("#request", "");
	assert.equal(await p.inputValue("#cap"), "6000");
	assert.equal(await p.inputValue("#distance"), "500");
	assert.ok(await p.isDisabled("#mandate"));
	await checkTitle(p);
	assert.match(await p.innerText("#plan"), /workshop under \$60\./i);
	await checkTonight(p);
});
test("exclusive walking limits differ from inclusive limits and precise kilometers survive conversion", async (t) => {
	const p = await open(t);
	for (const [text, amount, ok] of [
		["walk under 320 m", 319, false],
		["within 320 m", 320, true],
		["within 1.001 km", 1001, true],
	]) {
		await p.fill("#request", "Dinner and a workshop, " + text);
		await p.click("#send");
		if (ok) {
			await p.waitForSelector("#approval[open]");
			await p.click("#declineBooking");
		} else await p.waitForSelector("#problem:visible");
		await p.waitForSelector("#send:enabled");
		assert.equal((await signed(p)).maxDistanceMeters, amount);
		assert.ok(await p.isDisabled("#receipt"));
	}
});
test("unsupported shopping categories and ambiguous clocks cannot reach the router or be signed", async (t) => {
	const p = await open(t);
	await p.click("#settings");
	await p.fill("#key", crypto.randomUUID());
	await p.click("#save");
	for (const text of [
		"Compare flights to Paris",
		"Help me plan lunch next Friday",
		"Compare hotel offers in Sydney",
		"Dinner tomorrow at 7:30",
		"Dinner and dinner",
		"Dinner with a flight",
		"Please find a taxi",
		"Compare concert tickets",
	]) {
		await p.fill("#request", text);
		await p.click("#send");
		await p.waitForSelector("#send:enabled");
		assert.match(
			await p.innerText("#reply"),
			/clarify|limit|specify|choose/i,
			text,
		);
		assert.ok(await p.isDisabled("#mandate"));
	}
});
test("late starts, partial decimals and repeated categories fail safely", async () => {
	const { interpret } = await import("../src/intent.ts");
	const now = new Date(2027, 0, 2, 23, 59).getTime() / 1000;
	const parse = (text) =>
		interpret(
			text,
			{ cap: 6000, maxDistanceMeters: 500, cancellation: "free" },
			"workshop",
			true,
			now,
		);
	assert.equal(parse("Dinner, walk .3 km").maxDistanceMeters, 300);
	for (const text of [
		"Dinner today",
		"Dinner tonight",
		"Dinner and printing",
		"Dinner and dinner",
		"Dinner within 1.2.3 km",
		"Dinner under $4.4.5",
		"Dinner tomorrow at 12:30",
	])
		assert.equal(typeof parse(text), "string", text);
});
test("the separate demo honors the visible limits of a typed draft", async (t) => {
	const p = await open(t);
	await p.fill("#request", "Dinner and a workshop under $45, within 300 m");
	assert.equal(await p.inputValue("#cap"), "4500");
	await p.click("#run");
	await p.waitForSelector("#send:enabled");
	assert.equal(await p.isVisible("#seal"), false);
	assert.ok(await p.isVisible("#problem"));
	const plan = await signed(p);
	assert.equal(plan.cap, 4500);
	assert.equal(plan.maxDistanceMeters, 300);
});

test("the main action reviews the visible draft and never substitutes a default booking", async (t) => {
	const p = await open(t);
	const request = "Dinner only tomorrow at 7 pm under $55";
	await p.fill("#request", request);
	await p.click("#run");
	await p.waitForSelector("#approval[open]");
	assert.match(await p.innerText("#proposal"), /\$38\.00/);
	assert.ok(await p.isDisabled("#receipt"));
	await p.click("#declineBooking");
	await p.waitForSelector("#run:enabled");
	assert.equal(await p.inputValue("#request"), request);
	assert.ok(await p.isDisabled("#receipt"));
	const plan = await signed(p);
	assert.deepEqual(plan.items, ["dinner"]);
	assert.equal(plan.cap, 5500);
	assert.equal(
		plan.starts,
		await p.evaluate(() => {
			const d = new Date();
			d.setDate(d.getDate() + 1);
			return d.setHours(19, 0, 0, 0) / 1000;
		}),
	);
	await p.click("#run");
	await p.click("#confirmBooking");
	await p.waitForSelector("#receipt:enabled");
	assert.match(await p.innerText("#direct"), /38\.00/);
	for (const text of [
		"Dinner under $45 or $55",
		"  ",
		"Dinner and Oak & Pine under $55",
		"Dinner only and parking",
	]) {
		await p.fill("#request", text);
		await p.click("#run");
		await p.waitForSelector("#run:enabled");
		assert.match(await p.innerText("#reply"), /clarify|enter|choose/i);
		for (const button of ["#mandate", "#receipt"])
			assert.ok(await p.isDisabled(button));
		assert.ok(!(await p.isVisible("#approval")));
	}
	await p.click("#resetDraft");
	assert.equal(await p.inputValue("#request"), "");
	assert.ok(await p.isDisabled("#mandate"));
	await p.click("#run");
	await p.waitForSelector("#receipt:enabled");
	assert.match(await p.innerText("#direct"), /52\.00/);
});
test("an unseen draft edit requires a new review, including a change with the same start time", async (t) => {
	const p = await open(t);
	await p.fill("#request", "Dinner under $55");
	await p.evaluate(() => {
		document.querySelector("#request").value =
			"Dinner and a workshop under $70";
	});
	await p.click("#run");
	await p.waitForSelector("#run:enabled");
	assert.ok(await p.isDisabled("#mandate"));
	assert.match(await p.innerText("#intent"), /70\.00/);
	assert.ok(await p.isDisabled("#cap"));
	await p.press("#request", "Enter");
	await p.waitForSelector("#approval[open]");
	await p.click("#declineBooking");
	await p.waitForSelector("#run:enabled");
	await p.fill("#request", "");
	assert.ok(await p.isEnabled("#cap"));
	assert.equal(await p.inputValue("#cap"), "6000");
});

test("a valid evening preview stays fixed across a minute but an expired start cannot be signed", async (t) => {
	const p = await open(t);
	const now = await p.evaluate(() =>
		new Date(2026, 11, 27, 20, 41, 59).getTime(),
	);
	await p.clock.setFixedTime(new Date(now));
	await p.fill("#request", "Dinner and a workshop under $55");
	assert.match(await p.innerText("#intent"), /8:43/);
	await p.clock.setFixedTime(new Date(now + 1000));
	await p.click("#run");
	await p.waitForSelector("#approval[open]");
	await p.click("#declineBooking");
	await p.waitForSelector("#send:enabled");
	assert.equal((await signed(p)).starts, (now + 61000) / 1000);
	await p.clock.setFixedTime(new Date(now + 62000));
	await p.click("#send");
	await p.waitForSelector("#send:enabled");
	assert.ok(await p.isDisabled("#mandate"));
	assert.ok(await p.isDisabled("#receipt"));
	assert.match(await p.innerText("#reply"), /review/i);
	assert.match(await p.innerText("#intent"), /8:45/);
	await p.click("#send");
	await p.waitForSelector("#approval[open]");
	await p.click("#confirmBooking");
	await p.waitForSelector("#receipt:enabled");
	assert.equal((await signed(p)).starts, (now + 181000) / 1000);
});

test("relative days require fresh review after local midnight and an elapsed explicit time is rejected", async (t) => {
	const p = await open(t);
	const late = await p.evaluate(() =>
		new Date(2026, 11, 27, 23, 59, 40).getTime(),
	);
	await p.clock.setFixedTime(new Date(late));
	await p.fill("#request", "Dinner only tomorrow at 7 pm under $55");
	const first = await p.innerText("#intent");
	await p.clock.setFixedTime(new Date(late + 21000));
	await p.click("#run");
	await p.waitForSelector("#run:enabled");
	assert.ok(await p.isDisabled("#mandate"));
	assert.match(await p.innerText("#reply"), /review/i);
	assert.notEqual(await p.innerText("#intent"), first);
	await p.fill("#request", "Dinner only today at 00:04 under $55");
	assert.match(await p.innerText("#intent"), /review/i);
	await p.clock.setFixedTime(new Date(late + 260000));
	await p.click("#run");
	assert.ok(await p.isDisabled("#mandate"));
	assert.ok(await p.isDisabled("#receipt"));
	assert.match(await p.innerText("#reply"), /future/i);
});

async function checkTonight(p) {
	assert.equal(await p.textContent("#when"), "Tonight");
	assert.equal(await p.innerText("#when"), "TONIGHT");
}
async function checkTitle(p) {
	const title = p.locator("#demo h1");
	assert.equal(await title.count(), 1);
	assert.ok(await title.isVisible());
	assert.equal(
		(await title.innerText()).replace(/\s+/g, " "),
		"One night. Zero surprises.",
	);
	assert.ok(await p.isVisible(".intro #plan"));
}
test("the headline stays fixed through edits, ambiguity, cancellation, merchant switches and reset", async (t) => {
	const p = await open(t);
	await checkTitle(p);
	const workshop = "Dinner and a botanical print workshop under $60.";
	assert.equal(await p.innerText("#plan"), workshop);
	await checkTonight(p);
	assert.match(await p.innerText(".intro"), /3 hours/i);
	assert.match(
		await p.innerText(".intro"),
		/checks every quote, blocks hidden fees, and books directly with local merchants/i,
	);
	await p.selectOption("#cap", "8000");
	await p.waitForSelector("#run:enabled");
	assert.match(await p.innerText("#plan"), /under \$80\.$/);
	await p.fill("#request", "Dinner only tomorrow at 6:45 pm under $43.05");
	await checkTitle(p);
	assert.equal(await p.innerText("#plan"), "Dinner only under $43.05.");
	assert.match(await p.innerText("#when"), /6:45 PM/);
	await p.click("#run");
	await p.click("#declineBooking");
	await p.waitForSelector("#run:enabled");
	assert.equal(await p.innerText("#plan"), "Dinner only under $43.05.");
	assert.ok(await p.isDisabled("#receipt"));
	await p.fill("#request", "Dinner under $45 or $80");
	await p.click("#run");
	await checkTitle(p);
	assert.doesNotMatch(await p.innerText("#plan"), /\$|workshop|dinner/i);
	assert.doesNotMatch(await p.innerText("#when"), /6:45/);
	assert.ok(await p.isDisabled("#mandate"));
	await p.click("#resetDraft");
	await checkTitle(p);
	assert.match(await p.innerText("#plan"), /workshop under \$80\.$/);
	await checkTonight(p);
	await p.fill("#request", workshop);
	await p.click("#send");
	await p.waitForSelector("#approval[open]");
	await p.click("#declineBooking");
	await p.waitForSelector("#run:enabled");
	await p.fill("#request", "");
	await p.click("#builderTab");
	await p.fill("#business", "Maple Studio");
	await p.selectOption("#category", "service");
	await p.fill("#price", "12");
	await p.click("#useKit");
	await p.waitForSelector("#run:enabled");
	await checkTitle(p);
	assert.match(
		await p.innerText("#plan"),
		/service.*Maple Studio.*under \$80/i,
	);
	await p.fill("#request", workshop);
	await p.click("#run");
	assert.ok(await p.isDisabled("#mandate"));
	await p.fill("#request", "");
	await p.click("#removePeer");
	await p.waitForSelector("#run:enabled");
	assert.doesNotMatch(await p.innerText("#plan"), /Maple Studio/);
	assert.match(await p.innerText("#plan"), /workshop under \$80/);
});
