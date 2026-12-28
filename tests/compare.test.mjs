import test from "node:test";
import assert from "node:assert/strict";
import { journey, home } from "./journey.mjs";
const strict =
	"Dinner and a workshop tomorrow at 7 pm under $52, free cancellation, within 250 m";
test("approved comparison finds a closer workshop without weakening signed limits", async (t) => {
	const { p, visits } = await journey(t);
	await p.fill("#request", strict);
	await p.click("#send");
	await p.waitForSelector("#problem:visible");
	assert.deepEqual(visits, []);
	assert.match(await p.innerText("#problem"), /0\.00/);
	await p.click("#expand");
	await p.waitForSelector("#approval[open]");
	assert.match(
		await p.innerText("#proposal"),
		/Oak & Pine[\s\S]*51\.75.*180 m/,
	);
	const offers = await p.innerText("#offers");
	assert.match(offers, /Central Press.*72\.00.*fee/i);
	assert.match(offers, /Harbor Press.*52\.00.*budget.*walk/i);
	assert.match(offers, /Oak & Pine.*51\.75.*180 m/i);
	assert.ok(visits.includes("merchant/pricing.json"));
	assert.ok(await p.isDisabled("#receipt"));
	await p.selectOption("#change", "price");
	await p.click("#confirmBooking");
	await p.waitForSelector("#problem:visible");
	assert.match(await p.innerText("#problem"), /0\.00/);
	assert.ok(await p.isDisabled("#receipt"));
	await p.click("#expand");
	await p.click("#declineBooking");
	await p.waitForSelector("#run:enabled");
	assert.ok(await p.isDisabled("#receipt"));
	await p.click("#expand");
	await p.click("#confirmBooking");
	await p.waitForSelector("#receipt:enabled");
	await p.click("#mandate");
	const plan = JSON.parse(await p.innerText("#payload")).claims.constraints[0];
	assert.equal(plan.cap, 5200);
	assert.equal(plan.maxDistanceMeters, 250);
	assert.equal(plan.selection.id, "shop_oak_pine");
	assert.equal(plan.cancellation, "free");
	assert.match(await p.innerText("#when"), /7:00 PM/);
	await p.keyboard.press("Escape");
	assert.match(await p.innerText("#direct"), /51\.75/);
});
test("comparison is optional, includes cheaper local offers and stops on changed or missing files", async (t) => {
	const { p, visits } = await journey(t, 1280);
	await p.fill("#request", "Dinner only under $50");
	assert.ok(await p.isHidden("#compare"));
	await p.fill("#request", "Dinner and a workshop under $45 or $50");
	assert.ok(await p.isHidden("#compare"));
	await p.fill(
		"#request",
		"Dinner and a workshop under $60, cancellation optional",
	);
	assert.deepEqual(visits, []);
	await p.click("#compare");
	await p.waitForSelector("#approval[open]");
	assert.match(await p.innerText("#proposal"), /50\.00/);
	await p.click("#declineBooking");
	await p.waitForSelector("#run:enabled");
	await p.fill("#request", strict);
	for (const file of ["pricing.json", "shop_oak_pine.network.json"]) {
		const url = home + "merchant/" + file;
		await p.route(url, (r) => r.fulfill({ json: {} }));
		await p.click("#compare");
		await p.waitForSelector("#problem:visible");
		assert.match(await p.innerText("#problem"), /0\.00/);
		assert.ok(await p.isDisabled("#receipt"));
		assert.ok(await p.isDisabled("#mandate"));
		assert.ok(await p.isHidden("#approval"));
		await p.unroute(url);
	}
	await p.fill("#request", "Dinner and a workshop under $45");
	await p.click("#compare");
	await p.locator("#problem:visible").waitFor();
	assert.ok(await p.isDisabled("#receipt"));
	assert.ok(await p.isHidden("#approval"));
	assert.match(await p.innerText("#offers"), /Oak & Pine.*budget/i);
});
test("published terms changing during a comparison never issue a receipt", async (t) => {
	const { p } = await journey(t);
	await p.fill("#request", strict);
	await p.click("#compare");
	await p.waitForSelector("#approval[open]");
	await p.route(home + "merchant/pricing.json", (r) => r.fulfill({ json: {} }));
	await p.click("#confirmBooking");
	await p.waitForSelector("#problem:visible");
	assert.ok(await p.isDisabled("#receipt"));
	assert.match(await p.innerText("#problem"), /0\.00/);
	await p.unroute(home + "merchant/pricing.json");
	await p.fill("#request", "Dinner only under $55");
	assert.ok(await p.isHidden("#offers"));
	assert.ok(await p.isHidden("#expand"));
});
test("repeat comparison still needs approval, and editing exits comparison mode", async (t) => {
	const { p } = await journey(t);
	await p.click("#compare");
	await p.waitForSelector("#approval[open]");
	assert.ok(await p.isVisible("#offerReview p"));
	await p.click("#declineBooking");
	await p.waitForSelector("#run:enabled");
	assert.match(await p.innerText("#run"), /Compare again/);
	await p.click("#run");
	await p.waitForSelector("#approval[open]");
	assert.ok(await p.isDisabled("#receipt"));
	await p.click("#declineBooking");
	await p.selectOption("#cap", "4500");
	await p.waitForSelector("#run:enabled");
	assert.ok(await p.isHidden("#offers"));
	assert.match(await p.innerText("#run"), /Run demo/);
});
test("a replacement local dinner or prepaid price invalidates an open comparison", async (t) => {
	const { p } = await journey(t);
	for (const [file, query] of [
		["ember", strict],
		["arena", "Dinner and a workshop under $60, cancellation optional"],
	]) {
		await p.fill("#request", query);
		await p.click("#compare");
		await p.waitForSelector("#approval[open]");
		const url = home + file + ".network.json";
		await p.route(url, async (r) => {
			const metadata = (await import("node:fs/promises")).readFile;
			const json = JSON.parse(
				await metadata("public/" + file + ".network.json", "utf8"),
			);
			if (file === "ember") json.metadata.merchant.price = 4500;
			else json.metadata.prepaid = 2600;
			await r.fulfill({ json });
		});
		await p.click("#confirmBooking");
		await p.waitForSelector("#run:enabled");
		assert.ok(await p.isDisabled("#receipt"));
		assert.match(await p.innerText("#problem"), /0\.00/);
		assert.ok(await p.isHidden("#offers"));
		await p.unroute(url);
	}
});
test("the comparison and confirmation use a single snapshot until final revalidation", async (t) => {
	const { p } = await journey(t);
	const json = JSON.parse(
		await (await import("node:fs/promises")).readFile(
			"public/ember.network.json",
			"utf8",
		),
	);
	let count = 0;
	await p.route(home + "ember.network.json", async (r) => {
		if (++count > 1) json.metadata.merchant.price = 3810;
		await r.fulfill({ json });
	});
	await p.fill("#request", strict);
	await p.click("#compare");
	await p.waitForSelector("#approval[open]");
	assert.match(await p.innerText("#proposal"), /51\.75/);
	assert.match(await p.innerText("#offers"), /Oak & Pine.*51\.75/);
	await p.click("#confirmBooking");
	await p.waitForSelector("#run:enabled");
	assert.ok(await p.isDisabled("#receipt"));
	assert.equal(count, 2);
});
test("a local winner cannot rely on a stale studio comparison", async (t) => {
	const { p } = await journey(t);
	await p.fill(
		"#request",
		"Dinner and a workshop under $60, cancellation optional",
	);
	await p.click("#compare");
	await p.waitForSelector("#approval[open]");
	assert.match(await p.innerText("#proposal"), /50\.00/);
	await p.route(home + "merchant/pricing.json", (r) => r.fulfill({ json: {} }));
	await p.click("#confirmBooking");
	await p.waitForSelector("#run:enabled");
	assert.ok(await p.isDisabled("#receipt"));
	assert.match(await p.innerText("#problem"), /0\.00/);
});
