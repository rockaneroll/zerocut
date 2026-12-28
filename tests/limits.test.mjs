import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { serve } from "../scripts/server.mjs";

test("requests and limits wait for valid site data before accepting edits", async (t) => {
	const origin = await serve(t);
	const browser = await chromium.launch();
	t.after(() => browser.close());
	const page = await browser.newPage();
	const controls = [
		"#cap",
		"#cancel",
		"#distance",
		"#request",
		"#run",
		"#send",
		"#tryExample",
	];
	const status = Promise.withResolvers();
	await page.route("**/status.json", (route) =>
		status.promise.then(() => route.continue()),
	);
	try {
		await page.goto(origin);
		for (const control of controls)
			assert.ok(await page.isDisabled(control), control);
		assert.equal(await page.innerText("#budget"), "under $60.");
		assert.ok(await page.isHidden("#problem"));
	} finally {
		status.resolve();
	}
	await page.locator("#run:enabled").waitFor();
	for (const control of controls)
		assert.ok(await page.isEnabled(control), control);
	assert.ok(await page.isDisabled("#mandate"));
	await page.selectOption("#cap", "8000");
	await page.click("#mandate");
	assert.equal(await page.innerText("#budget"), "under $80.");
	const signed = JSON.parse(await page.innerText("#detail pre"));
	assert.equal(signed.claims.constraints[0].cap, 8000);
	await page.unroute("**/status.json");
	await page.route("**/status.json", (route) => route.fulfill({ json: {} }));
	await page.reload();
	await page.locator("#problem").waitFor();
	for (const control of [...controls, "#mandate"])
		assert.ok(await page.isDisabled(control), control);
	await page.unroute("**/status.json");
	await page.reload();
	await page.locator("#run:enabled").waitFor();
	assert.ok(await page.isHidden("#problem"));
	assert.equal(await page.innerText("#budget"), "under $60.");
	assert.ok(await page.isDisabled("#mandate"));
});
