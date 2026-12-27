import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { serve } from "../scripts/server.mjs";

async function open(t, width = 1360) {
	const origin = await serve(t);
	const browser = await chromium.launch();
	t.after(() => browser.close());
	const page = await browser.newPage({
		viewport: { width, height: 900 },
		reducedMotion: "reduce",
	});
	page.setDefaultTimeout(4000);
	const errors = [],
		logs = [],
		external = [];
	page.on("pageerror", (e) => errors.push(e.message));
	page.on("console", (m) => {
		logs.push(m.text());
		if (m.type() === "error") errors.push(m.text());
	});
	await page.route("**/*", (r) => {
		if (new URL(r.request().url()).origin === origin) return r.continue();
		external.push(r.request().url());
		return r.abort();
	});
	await page.goto(origin);
	await page.locator("#run:enabled").waitFor();
	return { page, errors, logs, external };
}
for (const width of [375, 1360])
	test("demo to verifiable receipt at " + width, async (t) => {
		const { page: p, errors, external } = await open(t, width);
		const fits = async () =>
			assert.ok(
				await p.evaluate(
					() => document.documentElement.scrollWidth <= innerWidth,
				),
			);
		await fits();
		await p.getByRole("button", { name: "Run demo" }).click();
		await p.getByText("Receipt verified", { exact: true }).first().waitFor();
		assert.match(await p.locator("#legacy").innerText(), /\$72\.00/);
		assert.match(await p.locator("#direct").innerText(), /\$52\.00/);
		for (const phrase of ["28%", "0%", "$14.56", "$20.00", "98", "KarPak"])
			assert.ok((await p.locator("body").innerText()).includes(phrase), phrase);
		for (const [id, expected] of [
			["identity", "dowhat"],
			["mandate", "mandate.checkout.open.1"],
			["frames", "PAYMENT-SIGNATURE"],
			["conflict", "SURGE"],
			["receipt", "signature"],
		]) {
			await p.locator("#" + id).click();
			const details = await p.locator("dialog[open] pre").innerText();
			assert.ok(details.includes(expected), id);
			if (id === "conflict") assert.match(details, /CANCELLATION/);
			await fits();
			await p.keyboard.press("Escape");
		}
		await p.locator("#run").click();
		await p.getByText("Receipt verified", { exact: true }).first().waitFor();
		await fits();
		assert.deepEqual(errors, []);
		assert.deepEqual(external, []);
	});
test("unusable discovery fails visibly and retry works", async (t) => {
	const { page: p } = await open(t);
	await p.route("**/agent-manifest.json", (route) =>
		route.fulfill({ json: {} }),
	);
	await p.locator("#run").click();
	await p.getByRole("alert").waitFor();
	assert.equal(await p.locator("#receipt").isDisabled(), true);
	await p.unroute("**/agent-manifest.json");
	await p.locator("#run").click();
	await p.getByText("Receipt verified", { exact: true }).first().waitFor();
});
test("BYOK sends only on consent, masks errors and forgets credentials", async (t) => {
	const { page: p, errors, external, logs } = await open(t, 390);
	const token = crypto.randomUUID();
	await p.locator("#run").click();
	await p.getByText("Receipt verified", { exact: true }).first().waitFor();
	await p.locator("#settings").click();
	await p.locator("#save").click();
	await p.locator("#configError:visible").waitFor();
	await p.locator("#endpoint").fill("http://example.org");
	await p.locator("#model").fill("example-model");
	await p.locator("#key").fill(token);
	await p.locator("#save").click();
	assert.ok(await p.locator("#configError").isVisible());
	await p.locator("#endpoint").fill("https://example.org/v1");
	await p.locator("#key").fill(token);
	await p.locator("#save").click();
	assert.equal(await p.locator("#key").inputValue(), "");
	assert.deepEqual(external, []);
	let calls = 0;
	await p.route("https://example.org/**", async (r) => {
		const req = r.request();
		assert.equal(req.url(), "https://example.org/v1/chat/completions");
		assert.equal(req.headers().authorization, "Bearer " + token);
		assert.ok(!req.postData().includes(token));
		calls++;
		await r.fulfill({
			json:
				calls === 1
					? { error: token }
					: { choices: [{ message: { content: "Two offers compared." } }] },
		});
	});
	await p.locator("#explain").click();
	await p
		.locator("#modelResult")
		.getByText(/unavailable/i)
		.waitFor();
	await p.locator("#explain").click();
	await p.getByText("Two offers compared.").waitFor();
	assert.equal(calls, 2);
	assert.ok(
		![
			...logs,
			await p.content(),
			await p.evaluate(() => JSON.stringify([localStorage, sessionStorage])),
		]
			.join("")
			.includes(token),
	);
	await p.locator("#settings").click();
	await p.locator("#forget").click();
	assert.equal(await p.locator("#explain").isVisible(), false);
	assert.deepEqual(errors, []);
});

test("all parking declined yields no confirmed receipt or savings, including malformed JSON", async (t) => {
	const { page: p } = await open(t);
	await p.route("**/karpak.network.json", async (r) => {
		const data = await (await r.fetch()).json();
		data.metadata.merchant.cancellation = "none";
		await r.fulfill({ json: data });
	});
	await p.locator("#run").click();
	await p.getByRole("alert").waitFor();
	assert.equal(await p.locator("#receipt").isDisabled(), true);
	assert.equal(await p.locator(".benefit").isVisible(), false);
	await p.route("**/agent-manifest.json", (r) =>
		r.fulfill({ contentType: "application/json", body: "bad" }),
	);
	await p.locator("#run").click();
	await p.getByRole("alert").waitFor();
	assert.equal(await p.locator("#mandate").isDisabled(), true);
});

test("messages and router formats use their matching headers and lose access on reload", async (t) => {
	const { page: p, external } = await open(t);
	const secret = crypto.randomUUID();
	for (const messages of [true, false]) {
		await p.locator("#run").click();
		await p.locator("#receipt:enabled").waitFor();
		await p.locator("#settings").click();
		await p.selectOption("#provider", messages ? "messages" : "router");
		await p.fill("#model", "sample");
		await p.fill("#key", secret);
		await p.click("#save");
		const base = messages
			? "https://api.anthropic.com/v1/messages"
			: "https://openrouter.ai/api/v1/chat/completions";
		await p.route(base, async (r) => {
			const h = r.request().headers();
			assert.equal(
				messages ? h["x-api-key"] : h.authorization,
				messages ? secret : "Bearer " + secret,
			);
			await r.fulfill({
				json: messages
					? { content: [{ text: "Result A" }] }
					: { choices: [{ message: { content: "Result B" } }] },
			});
		});
		await p.click("#explain");
		await p.getByText(messages ? "Result A" : "Result B").waitFor();
		await p.reload();
		await p.locator("#run:enabled").waitFor();
		await p.click("#run");
		await p.locator("#receipt:enabled").waitFor();
		assert.equal(await p.locator("#explain").isVisible(), false);
	}
	assert.deepEqual(external, []);
});

test("the last decline names only the affected node and violated rules", async (t) => {
	const { page: p } = await open(t);
	await p.route("**/karpak.network.json", async (r) => {
		const data = await (await r.fetch()).json();
		data.metadata.merchant.cancellation = "none";
		await r.fulfill({ json: data });
	});
	await p.click("#run");
	await p.getByRole("alert").waitFor();
	await p.click("#conflict");
	const reason = await p.locator("#detailSummary").innerText();
	assert.match(reason, /^Harbor Press was blocked before payment\./);
	assert.doesNotMatch(reason, /Harbor\s+Lot/i);
	assert.match(reason, /cancellation/i);
	assert.doesNotMatch(reason, /surge|fee|budget/i);
});

test("reports open at the top and cancelled provider edits do not change the saved profile", async (t) => {
	const { page: p } = await open(t, 375);
	await p.click("#run");
	await p.locator("#receipt:enabled").waitFor();
	await p.click("#frames");
	await p.locator("#detail pre").evaluate((e) => {
		e.scrollTop = 1800;
	});
	await p.keyboard.press("Escape");
	await p.click("#mandate");
	assert.equal(await p.locator("#detail pre").evaluate((e) => e.scrollTop), 0);
	await p.keyboard.press("Escape");
	await p.click("#settings");
	await p.fill("#model", "example");
	await p.fill("#key", crypto.randomUUID());
	await p.click("#save");
	await p.click("#settings");
	await p.selectOption("#provider", "messages");
	await p.keyboard.press("Escape");
	await p.click("#settings");
	assert.equal(await p.inputValue("#provider"), "chat");
	assert.equal(await p.inputValue("#endpoint"), "https://api.openai.com/v1");
});
