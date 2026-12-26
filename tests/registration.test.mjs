import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { serve } from "../scripts/server.mjs";
test("absent, incomplete and rejecting WebMCP hosts expose the fallback registry", async (t) => {
	const origin = await serve(t);
	const browser = await chromium.launch();
	t.after(() => browser.close());
	for (const host of ["absent", "partial", "throws", "rejects", "fixed"]) {
		const page = await browser.newPage();
		await page.addInitScript((mode) => {
			const value =
				mode === "absent"
					? undefined
					: mode === "partial"
						? {}
						: {
								registerTool() {
									if (mode === "rejects") return Promise.reject(Error());
									throw Error();
								},
							};
			Object.defineProperty(navigator, "modelContext", { value: undefined });
			Object.defineProperty(document, "modelContext", {
				value,
				configurable: mode !== "fixed",
			});
		}, host);
		await page.goto(origin);
		const result = await page.evaluate(async () => {
			const { modelContext } = await import("/runtime.js");
			const tool = modelContext.tools.get("zerocut_night_out");
			return {
				same: document.modelContext === modelContext,
				summary: (await tool.execute({})).content[0].text,
			};
		});
		assert.equal(result.same, host !== "fixed");
		assert.match(result.summary, /5200/);
		await page.close();
	}
});
