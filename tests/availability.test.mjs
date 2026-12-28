import test from "node:test";
import assert from "node:assert/strict";
import { journey, home } from "./journey.mjs";
test("plain requests preserve exact buyer limits and unsupported parties require clarification", async (t) => {
	const { p } = await journey(t);
	for (const text of [
		"Can you find dinner and a workshop under $60?",
		"I have $60 for dinner and a print workshop.",
		"Dinner and a print workshop under $60, no hidden fees",
		"Dinner and a workshop under $60, no more than 500m away",
	]) {
		await p.fill("#request", text);
		assert.match(await p.innerText("#plan"), /workshop under \$60/);
		assert.equal(await p.inputValue("#distance"), "500");
		await p.click("#run");
		await p.waitForSelector("#approval[open]");
		assert.match(await p.innerText("#proposal"), /52\.00/);
		await p.click("#declineBooking");
		await p.waitForSelector("#run:enabled");
	}
	for (const [text, reason] of [
		[
			"Dinner and a workshop for two under $60",
			/one (guest|person)|party size/i,
		],
		["Dinner for 3 people under $90", /one (guest|person)|party size/i],
		["Dinner under $45 or $80", /one (budget|limit|amount)/i],
		["Dinner and a workshop tonight or tomorrow", /one (day|date|start)/i],
		[
			"Dinner with free cancellation and non-refundable allowed",
			/one cancellation/i,
		],
		["Dinner with a surprise gift", /clarify/i],
		["Dinner tomorrow at 2 am under $45", /hours|closed|available/i],
		["Dinner and a workshop tomorrow at 10:30 pm", /hours|closed|available/i],
	]) {
		await p.fill("#request", text);
		await p.click("#send");
		await p.waitForSelector("#send:enabled");
		assert.match(await p.innerText("#reply"), reason, text);
		assert.ok(await p.isDisabled("#mandate"));
		assert.ok(await p.isDisabled("#receipt"));
		assert.ok(await p.isHidden("#approval"));
	}
});
test("a named studio uses approved discovery only by consent and cannot switch to prepaid", async (t) => {
	const { p, visits } = await journey(t);
	await p.fill(
		"#request",
		"Dinner and a workshop at Oak & Pine tomorrow at 7 pm under $55, cancellation optional",
	);
	await p.click("#send");
	assert.deepEqual(visits, []);
	assert.match(await p.innerText("#reply"), /Oak & Pine/);
	await p.click("#compare");
	await p.waitForSelector("#approval[open]");
	assert.match(await p.innerText("#proposal"), /Oak & Pine[\s\S]*51\.75/);
	await p.click("#declineBooking");
	await p.waitForSelector("#run:enabled");
	await p.fill("#request", "Dinner and Oak & Pine tomorrow at 2 am under $55");
	const before = visits.length;
	await p.click("#run");
	assert.equal(visits.length, before);
	assert.ok(await p.isDisabled("#mandate"));
});
test("published studio schedule, distance and availability agree with checkout", async (t) => {
	const { p } = await journey(t);
	await p.goto(home + "merchant/");
	await p.waitForSelector("#askStudio:visible");
	assert.match(await p.innerText("article"), /180 m/);
	await p.click("#askStudio");
	for (const [q, expected] of [
		["How far is it from dinner?", /180 m/],
		["How long is the class?", /90 minutes/],
		["When can dinner start?", /5.*9.*pm/i],
		["Are seats available?", /live|real|cannot book/i],
	]) {
		await p.fill("#question", q);
		await p.click("#answer");
		await p.waitForSelector("#answer:enabled");
		assert.match(await p.innerText("#terms"), expected);
	}
});
test("out-of-hours requests never transmit or sign and a new in-range time recovers", async (t) => {
	const { p, visits } = await journey(t);
	for (const time of ["4:59 pm", "9:01 pm", "02:00"]) {
		await p.fill(
			"#request",
			"Dinner and a workshop tomorrow at " + time + " under $60",
		);
		await p.click("#run");
		assert.match(await p.innerText("#reply"), /5.*9.*pm/i);
		assert.ok(await p.isDisabled("#mandate"));
		assert.ok(await p.isDisabled("#receipt"));
	}
	assert.deepEqual(visits, []);
	for (const time of ["5 pm", "9 pm"]) {
		await p.fill(
			"#request",
			"Dinner and a workshop tomorrow at " + time + " under $60",
		);
		await p.click("#run");
		await p.waitForSelector("#approval[open]");
		await p.click("#declineBooking");
		await p.waitForSelector("#run:enabled");
	}
});
test("late default rolls to tomorrow while an explicit tonight cannot silently roll over", async (t) => {
	const { p } = await journey(t);
	const late = await p.evaluate(() =>
		new Date(2026, 11, 27, 21, 41, 59).getTime(),
	);
	await p.clock.setFixedTime(new Date(late));
	await p.reload();
	await p.waitForSelector("#run:enabled");
	assert.equal(await p.textContent("#when"), "Tomorrow");
	assert.equal(await p.innerText("#when"), "TOMORROW");
	await p.fill("#request", "Dinner tonight under $45");
	await p.click("#send");
	assert.ok(await p.isDisabled("#mandate"));
	assert.match(await p.innerText("#reply"), /future|hours/i);
	await p.fill("#request", "Dinner and a workshop under $60");
	await p.click("#run");
	await p.waitForSelector("#approval[open]");
	await p.click("#declineBooking");
	await p.waitForSelector("#run:enabled");
	await p.click("#mandate");
	assert.equal(
		JSON.parse(await p.textContent("#payload")).claims.constraints[0].starts,
		await p.evaluate(() => new Date(2026, 11, 28, 19).getTime() / 1000),
	);
});
test("returning without connecting preserves the requested merchant even when cheaper offers exist", async (t) => {
	const { p, visits } = await journey(t);
	await p.fill(
		"#request",
		"Dinner and a workshop at Oak & Pine tomorrow at 7 pm under $55, cancellation optional",
	);
	await p.click("#studioLink");
	await p.click("#checkout");
	await p.waitForSelector("#builder:visible");
	await p.click("#demoTab");
	assert.match(await p.inputValue("#request"), /Oak & Pine/);
	await p.click("#run");
	assert.match(await p.innerText("#reply"), /Compare with Oak & Pine/);
	assert.ok(await p.isHidden("#approval"));
	assert.ok(await p.isDisabled("#mandate"));
	assert.deepEqual(visits, []);
	await p.click("#compare");
	await p.waitForSelector("#approval[open]");
	assert.match(await p.innerText("#proposal"), /Oak & Pine[\s\S]*51\.75/);
});
test("schedule and duration questions show the same published simulation", async (t) => {
	const { p } = await journey(t);
	await p.goto(home + "merchant/");
	await p.click("#askStudio");
	for (const q of [
		"What is your workshop schedule?",
		"What are your workshop times?",
		"How many minutes does the workshop last?",
	]) {
		await p.fill("#question", q);
		await p.click("#answer");
		await p.waitForSelector("#answer:enabled");
		assert.match(await p.innerText("#terms"), /90 minutes/);
	}
});
