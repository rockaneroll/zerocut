import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { serve } from "../scripts/server.mjs";

test("startup reports an empty session and fails visibly on missing or invalid data", async (t) => {
	const origin = await serve(t);
	const browser = await chromium.launch();
	t.after(() => browser.close());
	const page = await browser.newPage();
	await page.goto(origin);
	await page.getByText("No active mandate", { exact: true }).waitFor();
	for (const body of ["{}", "broken", null]) {
		await page.route("**/status.json", (route) =>
			body ? route.fulfill({ body }) : route.abort(),
		);
		await page.reload();
		await page.getByRole("alert").waitFor();
		assert.match(await page.getByRole("alert").innerText(), /Reload/);
	}
});
