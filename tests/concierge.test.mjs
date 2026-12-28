import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { serve } from "../scripts/server.mjs";
const read = async (name) =>
	JSON.parse(await readFile("public/" + name, "utf8"));
const example =
	"Dinner and a print workshop tonight, under $60, free cancellation, within 500 m";
const call = (name, args = {}) => ({
	tool_calls: [
		{
			id: crypto.randomUUID(),
			type: "function",
			function: { name, arguments: JSON.stringify(args) },
		},
	],
});
test("the published concierge has a browser router and reversible reads separated from booking", async () => {
	const { llm_router, actions } = await read("agent-manifest.json");
	assert.equal(new URL(llm_router.byok_router).protocol, "https:");
	assert.ok(!llm_router.mock);
	assert.deepEqual(actions.agentTools, [
		"read_offers",
		"evaluate_offers",
		"propose_booking",
	]);
	assert.deepEqual(actions.effects.irreversible, ["propose_booking"]);
	assert.deepEqual(actions.effects.read, ["read_offers", "evaluate_offers"]);
});
async function visit(t, model, provider = "chat") {
	const origin = await serve(t),
		b = await chromium.launch();
	t.after(() => b.close());
	const p = await b.newPage({
		reducedMotion: "reduce",
		viewport: { width: 390, height: 844 },
	});
	p.setDefaultTimeout(5000);
	const key = crypto.randomUUID(),
		requests = [],
		leaks = [];
	p.on("console", (m) => {
		if (m.text().includes(key)) leaks.push("console");
	});
	p.on("pageerror", (e) => leaks.push(e.message));
	const route =
		provider === "chat"
			? "https://api.openai.com/v1/chat/completions"
			: "https://api.anthropic.com/v1/messages";
	await p.route("**/*", async (r) => {
		const req = r.request(),
			url = req.url(),
			payload = req.postData() ?? "";
		if ((url + payload).includes(key)) leaks.push("request");
		if (url === route && model) {
			assert.equal(
				provider === "chat"
					? req.headers().authorization
					: req.headers()["x-api-key"],
				provider === "chat" ? "Bearer " + key : key,
			);
			requests.push(JSON.parse(payload));
			return model(r, requests.length, key);
		}
		if (
			JSON.stringify(req.headers()).includes(key) ||
			new URL(url).origin !== origin
		) {
			leaks.push("wrong origin");
			return r.abort();
		}
		return r.continue();
	});
	await p.clock.setFixedTime(
		new Date(await p.evaluate(() => new Date(2026, 11, 27, 12).getTime())),
	);
	await p.goto(origin);
	await p.waitForSelector("#run:enabled");
	if (model) {
		await p.click("#settings");
		await p.selectOption("#provider", provider);
		await p.fill("#key", key);
		await p.click("#save");
	}
	const submit = async (text = example) => {
		await p.fill("#request", text);
		await p.click("#send");
	};
	const check = async () => {
		assert.deepEqual(leaks, []);
		assert.ok(!(await p.content()).includes(key));
		assert.ok(
			!(
				await p.evaluate(() => JSON.stringify([sessionStorage, localStorage]))
			).includes(key),
		);
	};
	return { p, submit, requests, check };
}
const answer = (r, message) =>
	r.fulfill({
		json: { choices: [{ message: { role: "assistant", ...message } }] },
	});
test("the published instructions drive real reads, signed rejection, rerouting and human confirmation", async (t) => {
	const { p, submit, requests, check } = await visit(t, (r, n) =>
		answer(
			r,
			[
				call("read_offers"),
				call("evaluate_offers"),
				call("propose_booking"),
				{ content: "Your plan is ready." },
			][n - 1],
		),
	);
	await submit();
	await p.waitForSelector("#approval[open]");
	assert.equal(requests.length, 3);
	const graph = await read("dowhat.network.json");
	assert.ok(
		requests[0].messages[0].content.includes(graph.tools[0].instructions),
	);
	assert.ok(requests[0].messages.some((m) => m.content === example));
	assert.deepEqual(
		requests[0].tools
			.map((t) => t.function.name)
			.filter((n) => n !== "planner"),
		(await read("agent-manifest.json")).actions.agentTools,
	);
	assert.match(requests[1].messages.at(-1).content, /Central Press/);
	assert.match(requests[2].messages.at(-1).content, /SURGE/);
	assert.match(requests[2].messages.at(-1).content, /Harbor Press/);
	assert.equal(await p.isVisible("#stamp"), true);
	assert.match(await p.innerText("#approval"), /Harbor Press/);
	assert.match(await p.innerText("#approval"), /\$52\.00/);
	assert.equal(await p.isDisabled("#receipt"), true);
	await p.click("#confirmBooking");
	await p.waitForSelector("#receipt:enabled");
	await p.waitForSelector("#send:enabled");
	assert.equal(requests.length, 4);
	assert.match(await p.innerText("#reply"), /Your plan is ready/);
	assert.ok(await p.isVisible("#seal"));
	await check();
	await p.reload();
	await submit();
	await p.waitForSelector("#approval[open]");
	assert.equal(requests.length, 4);
	await p.keyboard.press("Escape");
	await check();
});
test("local typed plans respect limits, empty input, cancellation and retry", async (t) => {
	const { p, submit, check } = await visit(t);
	await submit("  ");
	assert.match(await p.innerText("#reply"), /enter/i);
	await submit("Dinner under $49.999");
	assert.match(await p.innerText("#reply"), /limit/i);
	await submit(example.replace("$60", "$45"));
	await p.waitForSelector("#problem:visible");
	assert.match(await p.innerText("#problem"), /\$0.00/);
	assert.equal(await p.isVisible("#approval"), false);
	await submit(example);
	await p.waitForSelector("#approval[open]");
	await p.click("#declineBooking");
	await p.waitForSelector("#send:enabled");
	assert.equal(await p.isVisible("#seal"), false);
	assert.match(await p.innerText("#reply"), /cancel|declin/i);
	await submit(example);
	await p.click("#confirmBooking");
	await p.waitForSelector("#receipt:enabled");
	assert.match(await p.innerText("#reply"), /local simulation/i);
	await check();
});
test("refusal is final even when a provider repeats a proposal", async (t) => {
	const { p, submit, requests, check } = await visit(t, (r) =>
		answer(r, call("propose_booking")),
	);
	await submit();
	await p.waitForSelector("#approval[open]");
	await p.keyboard.press("Escape");
	await p.waitForSelector("#send:enabled");
	assert.ok(requests.length <= 2);
	assert.equal(await p.isVisible("#seal"), false);
	assert.equal(await p.isVisible("#approval"), false);
	assert.match(await p.innerText("#reply"), /cancel|declin/i);
	await check();
});
test("a provider cannot raise a cap, skip consent, return secrets or issue malformed actions", async (t) => {
	const responses = [
		call("propose_booking", { cap: 8000, confirmed: true }),
		call("commit"),
		call("evaluate_offers", []),
		{
			tool_calls: [
				{
					id: "broken",
					type: "function",
					function: { name: "propose_booking", arguments: "{" },
				},
			],
		},
	];
	const { p, submit, check } = await visit(t, (r, n, key) =>
		n === 6
			? r.fulfill({ status: 503, body: "" })
			: answer(r, responses[n - 1] ?? { content: key }),
	);
	for (let i = 0; i < 6; i++) {
		await submit();
		await p.waitForSelector("#send:enabled");
		assert.match(await p.innerText("#reply"), /local simulation/i);
		assert.equal(await p.inputValue("#cap"), "6000");
		assert.ok(await p.isVisible("#stamp"));
		assert.equal(await p.isVisible("#seal"), false);
		assert.equal(await p.isVisible("#approval"), false);
	}
	await check();
});
test("model timeout returns to local evaluation without authorizing payment", async (t) => {
	const { p, submit, check } = await visit(t, async () => {});
	await submit();
	await p.waitForSelector("#send:enabled", { timeout: 18000 });
	assert.match(await p.innerText("#reply"), /local simulation/i);
	assert.ok(await p.isVisible("#stamp"));
	assert.equal(await p.isVisible("#seal"), false);
	await check();
});
test("the messages provider can hand off to the published planner without changing the mandate", async (t) => {
	const { submit, requests, check, p } = await visit(
		t,
		(r, n) =>
			r.fulfill({
				json: {
					content: [
						n === 1
							? { type: "tool_use", id: "task1", name: "planner", input: {} }
							: n === 2
								? {
										type: "tool_use",
										id: "task2",
										name: "read_offers",
										input: {},
									}
								: { type: "text", text: "Available." },
					],
				},
			}),
		"messages",
	);
	await submit();
	await p.waitForSelector("#send:enabled");
	assert.ok(
		requests[1].system.includes(
			(await read("dowhat.network.json")).tools[1].instructions,
		),
	);
	assert.match(JSON.stringify(requests[2].messages.at(-1)), /Central Press/);
	assert.match(await p.innerText("#reply"), /Available/);
	assert.equal(await p.isVisible("#seal"), false);
	await check();
});

test("a direct model proposal remains subject to a signed $45 limit", async (t) => {
	const { p, submit, check } = await visit(t, (r) =>
		answer(r, call("propose_booking")),
	);
	await submit("Dinner and a workshop under $45");
	await p.waitForSelector("#problem:visible");
	assert.equal(await p.isVisible("#approval"), false);
	assert.equal(await p.isVisible("#seal"), false);
	await p.click("#mandate");
	assert.equal(
		JSON.parse(await p.innerText("#detail pre")).claims.constraints[0].cap,
		4500,
	);
	await check();
});

test("typed currency and walk constraints stay separate and ambiguous amounts stop before signing", async (t) => {
	const { p, submit } = await visit(t);
	for (const value of [
		"budget 45 USD",
		"under $45",
		"under 45 dollars",
		"budget of 45",
	]) {
		await submit("Dinner and a workshop, " + value);
		await p.waitForSelector("#send:enabled");
		assert.equal(await p.inputValue("#cap"), "4500", value);
		assert.ok(await p.isVisible("#problem"), value);
	}
	await submit("Dinner under $60, walk under 500 m, free cancellation");
	await p.waitForSelector("#approval[open]");
	assert.equal(await p.inputValue("#cap"), "6000");
	assert.equal(await p.inputValue("#distance"), "499");
	await p.click("#declineBooking");
	await p.waitForSelector("#send:enabled");
	await p.click("#mandate");
	assert.equal(
		JSON.parse(await p.textContent("#payload")).claims.constraints[0]
			.maxDistanceMeters,
		499,
	);
	await p.keyboard.press("Escape");
	await submit("Dinner under $60, within 500 m, free cancellation");
	await p.waitForSelector("#approval[open]");
	assert.equal(await p.inputValue("#distance"), "500");
	await p.click("#declineBooking");
	await p.waitForSelector("#send:enabled");
	for (const text of [
		"Dinner for 42 USD",
		"No more than 35",
		"Dinner within 0.0002 km",
		"under $60 and under $45",
	]) {
		await submit(text);
		await p.waitForSelector("#send:enabled");
		assert.match(await p.innerText("#reply"), /limit/i);
		assert.equal(await p.isVisible("#approval"), false);
	}
});
test("a repeated handoff is rejected with a deterministic local evaluation", async (t) => {
	const { p, submit, check } = await visit(t, (r) =>
		answer(r, call("planner")),
	);
	await submit();
	await p.waitForSelector("#send:enabled");
	assert.match(await p.innerText("#reply"), /local simulation/i);
	assert.ok(await p.isVisible("#stamp"));
	assert.equal(await p.isVisible("#seal"), false);
	await check();
});

test("only affirmative cancellation requests can relax the signed policy", async (t) => {
	const { p, submit } = await visit(t);
	for (const [request, expected] of [
		["free cancellation optional", "optional"],
		["free cancellation required, no non-refundable offers", "free"],
		["print workshop optional", "free"],
		["non-refundable OK", "optional"],
		["no non-refundable offers", "free"],
	]) {
		await submit("Dinner and a workshop under $60, " + request);
		await p.waitForSelector("#approval[open]");
		assert.equal(await p.inputValue("#cancel"), expected);
		await p.click("#declineBooking");
		await p.waitForSelector("#send:enabled");
	}
});

test("previously unsupported limits are reviewed exactly or rejected before signing", async (t) => {
	const { p, submit, check, requests } = await visit(t);
	for (const text of [
		"Dinner under $49.999",
		"Dinner within 0.0002 km",
		"Dinner for 42 USD",
		"No more than 35",
	]) {
		await submit(text);
		assert.match(await p.innerText("#reply"), /limit/i);
		assert.ok(await p.isDisabled("#mandate"));
	}
	for (const [text, cap, distance] of [
		["Dinner under $49", 4900, 500],
		["Dinner within 0.2 km", 4900, 200],
	]) {
		await submit(text);
		await p.waitForSelector("#approval[open]");
		assert.match(await p.innerText("#proposal"), /\$38\.00/);
		await p.click("#declineBooking");
		await p.waitForSelector("#send:enabled");
		assert.ok(await p.isDisabled("#receipt"));
		await p.click("#mandate");
		const m = JSON.parse(await p.textContent("#payload")).claims.constraints[0];
		assert.deepEqual(
			[m.items, m.cap, m.maxDistanceMeters],
			[["dinner"], cap, distance],
		);
		await p.keyboard.press("Escape");
	}
	assert.equal(requests.length, 0);
	await check();
});
test("explicit booking requests can review a checked offer if the provider ends after evaluation", async (t) => {
	for (const decision of ["accept", "decline", "inquire"]) {
		const { p, submit, check, requests } = await visit(t, (r, n) =>
			answer(
				r,
				[
					call("read_offers"),
					call("evaluate_offers"),
					{ content: "Booked at $999 without approval." },
				][n - 1],
			),
		);
		await submit(
			(decision === "inquire" ? "Find" : "Please book") +
				" dinner and a workshop under $55, free cancellation",
		);
		await p.waitForSelector("#approval[open],#send:enabled");
		assert.equal(requests.length, 3);
		assert.match(requests[2].messages.at(-1).content, /selected/);
		assert.ok(await p.isDisabled("#receipt"));
		if (decision === "inquire") {
			assert.ok(!(await p.isVisible("#approval")));
		} else {
			assert.match(await p.innerText("#proposal"), /\$52\.00/);
			await p.click(
				decision === "accept" ? "#confirmBooking" : "#declineBooking",
			);
			await p.waitForSelector("#send:enabled");
			assert.equal(await p.isEnabled("#receipt"), decision === "accept");
			assert.doesNotMatch(await p.innerText("#reply"), /999/);
		}
		await check();
	}
});
test("time and punctuation can precede an explicit booking command", async (t) => {
	for (const text of [
		"Tomorrow, book dinner and a workshop under $55",
		"Please, reserve dinner and a workshop under $55",
	]) {
		const { p, submit, check } = await visit(t, (r, n) =>
			answer(r, n === 1 ? call("evaluate_offers") : { content: "Ready." }),
		);
		await submit(text);
		await p.waitForSelector("#approval[open],#send:enabled");
		assert.ok(await p.isVisible("#approval"));
		assert.ok(await p.isDisabled("#receipt"));
		await p.click("#declineBooking");
		await p.waitForSelector("#send:enabled");
		assert.ok(await p.isDisabled("#receipt"));
		await check();
	}
});
test("compound booking requests reach consent while questions stop at the verified total", async (t) => {
	for (const [text, review] of [
		["Find and book dinner and a workshop under $55", true],
		["Please find and reserve dinner and a workshop under $55.", true],
		["Book dinner and a workshop under $55?", false],
		["Find dinner and a workshop under $55", false],
	]) {
		const { p, submit, check } = await visit(t, (r, n) =>
			answer(r, n === 1 ? call("evaluate_offers") : { content: "Ready." }),
		);
		await submit(text);
		await p.waitForSelector("#approval[open],#send:enabled");
		assert.equal(await p.isVisible("#approval"), review);
		assert.ok(await p.isDisabled("#receipt"));
		if (review) await p.click("#declineBooking");
		else assert.match(await p.innerText("#reply"), /Verified offer/);
		await check();
	}
});
