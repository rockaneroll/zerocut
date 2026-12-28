import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { serve } from "../scripts/server.mjs";
async function visit(t, width = 390) {
	const home = await serve(t, { production: true }),
		b = await chromium.launch();
	t.after(() => b.close());
	const p = await b.newPage({
		viewport: { width, height: 844 },
		reducedMotion: "reduce",
	});
	p.setDefaultTimeout(5000);
	const secret = crypto.randomUUID(),
		all = [],
		calls = [],
		leaks = [];
	p.on("console", (m) => all.push(m.text()));
	p.on("pageerror", (e) => leaks.push(e.message));
	let respond = (r) => r.fulfill({ status: 401, json: { message: secret } });
	await p.route("**/*", (r) => {
		const req = r.request(),
			u = new URL(req.url());
		if ((req.url() + req.postData()).includes(secret)) leaks.push("content");
		if (u.origin === home) {
			if (JSON.stringify(req.headers()).includes(secret)) leaks.push("local");
			return r.continue();
		}
		if (
			u.href !== "https://api.openai.com/v1/chat/completions" ||
			req.headers().authorization !== "Bearer " + secret
		) {
			leaks.push("unexpected destination");
			return r.abort();
		}
		calls.push(u.origin);
		return respond(r);
	});
	await p.goto(home);
	await p.waitForSelector("#send:enabled");
	async function check() {
		assert.deepEqual(leaks, []);
		assert.ok(
			![
				...all,
				await p.content(),
				await p.evaluate(() => JSON.stringify([localStorage, sessionStorage])),
			]
				.join("")
				.includes(secret),
		);
	}
	return {
		p,
		secret,
		calls,
		check,
		set: (fn) => {
			respond = fn;
		},
	};
}
for (const width of [390, 768, 1280])
	test("router policy and onboarding are accurate at " + width, async (t) => {
		const { p, secret, calls, check } = await visit(t, width);
		await p.click("#settings");
		assert.match(await p.innerText("#config"), /preset/i);
		for (const [url, reason] of [
			["https://unlisted.invalid/v1", /not allowed|preset/i],
			["https://api.anthropic.com/v1", /provider|protocol/i],
			["https://api.openai.com/v1/chat/completions", /base|path/i],
			["https://api.openai.com/v1?x=1", /HTTPS|address/i],
		]) {
			await p.fill("#endpoint", url);
			await p.fill("#key", secret);
			await p.click("#save");
			assert.ok(await p.isVisible("#configError"));
			assert.match(await p.innerText("#configError"), reason);
			assert.ok(
				await p.evaluate(
					() =>
						document.documentElement.scrollWidth <= innerWidth &&
						document.querySelector("#config").scrollWidth <=
							document.querySelector("#config").clientWidth,
				),
			);
		}
		await p.fill("#endpoint", "https://api.openai.com/v1/");
		await p.fill("#key", secret);
		await p.click("#save");
		assert.match(await p.innerText("#mode"), /api.openai.com/);
		assert.deepEqual(calls, []);
		await p.click("#settings");
		await p.fill("#endpoint", "https://other.invalid/api");
		await p.fill("#key", crypto.randomUUID());
		await p.click("#save");
		await p.keyboard.press("Escape");
		await p.fill("#request", "Dinner under $55");
		await p.click("#send");
		await p.waitForSelector("#send:enabled");
		assert.equal(calls.length, 1);
		assert.match(await p.innerText("#reply"), /authentication|key rejected/i);
		await p.reload();
		await p.waitForSelector("#run:enabled");
		assert.match(await p.innerText("#mode"), /local simulation/i);
		await p.click("#tryExample");
		assert.ok((await p.inputValue("#request")).includes("$55"));
		assert.ok(await p.isDisabled("#mandate"));
		assert.ok(await p.isDisabled("#receipt"));
		assert.match(await p.innerText("#intent"), /sign/i);
		assert.equal(calls.length, 1);
		await check();
	});
test("provider diagnostics classify failures, protect secrets, and never commit fallback", async (t) => {
	const { p, secret, calls, set, check } = await visit(t);
	await p.click("#settings");
	await p.fill("#key", secret);
	await p.click("#save");
	for (const [code, pattern] of [
		[401, /authenticat|key rejected/i],
		[403, /permission|access/i],
		[404, /model|endpoint/i],
		[422, /model|request/i],
		[429, /rate|quota/i],
		[500, /temporarily|service/i],
		[0, /network|browser/i],
		[200, /invalid|unsupported/i],
	]) {
		set((r) =>
			code ? r.fulfill({ status: code, json: { message: secret } }) : r.abort(),
		);
		await p.fill("#request", "Dinner and a workshop under $60");
		await p.click("#send");
		await p.waitForSelector("#send:enabled");
		const text = await p.innerText("#reply");
		assert.match(text, pattern);
		assert.match(text, /local simulation/i);
		assert.ok(await p.isDisabled("#receipt"));
		assert.equal(await p.isVisible("#approval"), false);
		await check();
	}
	assert.equal(calls.length, 8);
	await p.click("#run");
	await p.waitForSelector("#approval[open]");
	assert.equal(
		await p.inputValue("#request"),
		"Dinner and a workshop under $60",
	);
	assert.match(await p.innerText("#proposal"), /Harbor Press[\s\S]*52\.00/);
	assert.ok(await p.isDisabled("#receipt"));
	assert.equal(calls.length, 8);
	await p.click("#confirmBooking");
	await p.waitForSelector("#receipt:enabled");
	assert.equal(calls.length, 8);
	set((r) => r.fulfill({ status: 429, body: secret }));
	await p.click("#explain");
	await p.waitForSelector("#explain:enabled");
	assert.equal(calls.length, 9);
	assert.match(await p.innerText("#modelResult"), /rate|quota/i);
	assert.ok(await p.isEnabled("#receipt"));
	await check();
});

test("a timeout names the delay without retrying or authorizing a payment", async (t) => {
	const { p, secret, calls, set, check } = await visit(t);
	await p.click("#settings");
	await p.fill("#key", secret);
	await p.click("#save");
	set(async () => {});
	await p.fill("#request", "Dinner only under $49");
	await p.click("#send");
	await p.waitForSelector("#send:enabled", { timeout: 18000 });
	assert.match(await p.innerText("#reply"), /timed out/i);
	assert.match(await p.innerText("#reply"), /local simulation/i);
	assert.equal(calls.length, 1);
	assert.ok(await p.isDisabled("#receipt"));
	await check();
});
test("the editable example starts at the beginning on narrow screens", async (t) => {
	const { p, check } = await visit(t);
	for (const width of [390, 768, 1280]) {
		await p.setViewportSize({ width, height: 844 });
		await p.click("#tryExample");
		await p.evaluate(
			() =>
				new Promise((resolve) =>
					requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
				),
		);
		assert.equal(
			await p.locator("#request").evaluate((el) => el.scrollLeft),
			0,
		);
		assert.match(await p.inputValue("#request"), /^Dinner and/);
		assert.ok(await p.isDisabled("#mandate"));
	}
	await check();
});
