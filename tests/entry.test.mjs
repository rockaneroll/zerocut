import assert from "node:assert/strict";
import test from "node:test";
import { home, journey } from "./journey.mjs";
for (const width of [390, 1280])
	test(
		"the first merchant tab click opens the builder even with slow modules at " +
			width,
		async (t) => {
			const { p } = await journey(t, width);
			const gate = Promise.withResolvers();
			const script = home + "main.js";
			await p.route(script, (r) => gate.promise.then(() => r.fallback()));
			await p.reload({ waitUntil: "commit" });
			await p.waitForSelector("#builderTab:visible");
			try {
				for (const id of ["builderTab", "settings", "demoTab", "run"])
					assert.ok(await p.isDisabled("#" + id), id);
			} finally {
				gate.resolve();
			}
			await p.click("#builderTab");
			assert.ok(await p.isVisible("#business"));
			await p.click("#studioSample");
			assert.ok(await p.isEnabled("#downloadKit"));
			await p.click("#demoTab");
			await p.click("#settings");
			assert.ok(await p.isVisible("#config"));
			await p.keyboard.press("Escape");
			await p.waitForSelector("#run:enabled");
		},
	);
test("a missing checkout module ends loading and offers recovery without activating dead controls", async (t) => {
	const { p } = await journey(t);
	const script = home + "main.js";
	await p.route(script, (r) => r.abort());
	await p.reload();
	await p.waitForSelector("#problem:visible");
	assert.match(await p.innerText("#problem"), /reload/i);
	assert.match(await p.innerText("#run"), /unavailable/i);
	assert.equal(await p.getAttribute("#run", "aria-busy"), "false");
	assert.equal(await p.locator("#receipt").count(), 0);
	assert.equal(await p.locator("#inspector button:enabled").count(), 0);
	assert.ok(await p.isHidden("#seal"));
	for (const id of ["builderTab", "settings", "run"])
		assert.ok(await p.isDisabled("#" + id), id);
	await p.unroute(script);
	await p.reload();
	await p.click("#builderTab");
	assert.ok(await p.isVisible("#business"));
});
