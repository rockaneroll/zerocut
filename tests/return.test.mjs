import test from "node:test";
import assert from "node:assert/strict";
import { journey, home } from "./journey.mjs";
async function back(p) {
	await p.click("#studioLink");
	assert.equal(p.url(), home + "merchant/");
	await p.click("#checkout");
	await p.waitForSelector("#builder:visible");
}
async function connect(p) {
	await p.click("#connect");
	await p.waitForSelector("#selected:visible");
	await p.waitForSelector("#run:enabled");
}
test("return keeps stricter limits, never a key or signed token, and cannot silently expand a budget", async (t) => {
	const { p, visits } = await journey(t);
	await p.selectOption("#cap", "4500");
	await p.selectOption("#distance", "250");
	await p.waitForSelector("#mandate:enabled");
	await back(p);
	assert.match(await p.innerText("#peerPanel"), /45.*250/s);
	assert.deepEqual(visits, []);
	await connect(p);
	assert.equal(await p.inputValue("#cap"), "4500");
	assert.equal(await p.inputValue("#distance"), "250");
	assert.ok(await p.isDisabled("#mandate"));
	await p.click("#run");
	await p.waitForSelector("#problem:visible");
	assert.ok(await p.isDisabled("#receipt"));
	assert.match(await p.innerText("#problem"), /0\.00/);
	await p.fill("#request", "Dinner and a workshop under $80");
	let challenged = false;
	p.once("dialog", async (d) => {
		challenged = true;
		await d.dismiss();
	});
	await p.click("#run");
	await p.waitForSelector("#run:enabled");
	assert.ok(challenged);
	assert.ok(await p.isDisabled("#receipt"));
});
test("return restores time, exact cents, cancellation and dinner only as a draft requiring confirmation", async (t) => {
	const { p } = await journey(t, 1280);
	await p.fill(
		"#request",
		"Dinner only tomorrow at 7 pm under $55.25 within 425 m, cancellation optional",
	);
	const when = await p.innerText("#when");
	await back(p);
	await connect(p);
	assert.equal(await p.innerText("#when"), when);
	assert.match(await p.innerText("#plan"), /Dinner only under \$55.25/);
	assert.equal(await p.inputValue("#cancel"), "optional");
	assert.equal(await p.inputValue("#distance"), "425");
	assert.equal(await p.evaluate(() => sessionStorage.length), 0);
	await p.click("#run");
	await p.waitForSelector("#approval[open]");
	assert.match(await p.innerText("#proposal"), /38\.00/);
	await p.click("#declineBooking");
	assert.ok(await p.isDisabled("#receipt"));
});
test("invalid return data explains the reset without signing", async (t) => {
	const { p } = await journey(t);
	await p.selectOption("#cap", "4500");
	await p.waitForSelector("#mandate:enabled");
	await p.click("#studioLink");
	const stored = await p.evaluate(() => {
		const bytes = JSON.stringify(sessionStorage);
		for (const key of Object.keys(sessionStorage))
			sessionStorage.setItem(key, "{");
		return bytes;
	});
	assert.match(stored, /4500/);
	assert.doesNotMatch(stored, /signature|token|API|jti|cnf|claims/i);
	await p.click("#checkout");
	await p.waitForSelector("#builder:visible");
	assert.match(await p.innerText("#peerPanel"), /could not restore/i);
	assert.ok(await p.isDisabled("#mandate"));
});
test("custom parking and service quotes never invent a workshop rejection", async (t) => {
	const { p } = await journey(t);
	for (const category of ["parking", "service"]) {
		await p.click("#builderTab");
		await p.fill("#business", "Lot 12");
		await p.selectOption("#category", category);
		await p.fill("#price", "11.50");
		await p.click("#useKit");
		await p.waitForSelector("#selected:visible");
		await p.click("#run");
		await p.waitForSelector("#receipt:enabled");
		assert.ok(await p.isHidden("#stamp"));
		assert.doesNotMatch(
			await p.innerText("#record"),
			/workshop|Press|Rerouted/i,
		);
		assert.match(await p.innerText("#direct"), /49\.50/);
		await p.selectOption("#cap", "4500");
		await p.click("#run");
		await p.waitForSelector("#problem:visible");
		assert.match(await p.innerText("#record"), /Lot 12/);
		assert.doesNotMatch(
			await p.innerText("#record"),
			/workshop|Press|Rerouted/i,
		);
		await p.selectOption("#cap", "6000");
		await p.waitForSelector("#run:enabled");
	}
});
test("a merchant name cannot turn parking into a workshop", async (t) => {
	const { p } = await journey(t);
	await p.click("#builderTab");
	await p.fill("#business", "Oak & Pine");
	await p.selectOption("#category", "parking");
	await p.fill("#price", "13.75");
	await p.click("#useKit");
	await p.click("#run");
	await p.waitForSelector("#receipt:enabled");
	assert.ok(await p.isHidden("#stamp"));
	assert.match(await p.innerText("#direct"), /Parking/);
});
test("reloading a review and restoring a zero-meter limit retain the original constraints", async (t) => {
	const { p } = await journey(t);
	await p.fill("#request", "Dinner and a workshop under $45 under 1 m");
	await back(p);
	await p.reload();
	await p.waitForSelector("#builder:visible");
	await connect(p);
	assert.equal(await p.inputValue("#cap"), "4500");
	assert.equal(await p.inputValue("#distance"), "0");
	await p.fill("#request", "Dinner and a workshop under $80");
	p.once("dialog", (d) => d.dismiss());
	await p.click("#studioLink");
	assert.equal(p.url(), home + "?merchant=shop_oak_pine");
});
test("a missing draft requires an explicit new-plan choice and removing a merchant cannot auto-sign", async (t) => {
	const { p } = await journey(t);
	await p.selectOption("#cap", "4500");
	await p.waitForSelector("#mandate:enabled");
	await p.click("#studioLink");
	await p.evaluate(() => sessionStorage.clear());
	await p.click("#checkout");
	await p.waitForSelector("#builder:visible");
	assert.match(await p.innerText("#connect"), /new.*\$60/i);
	await connect(p);
	await p.click("#removePeer");
	await p.waitForSelector("#run:enabled");
	assert.ok(await p.isDisabled("#mandate"));
	assert.ok(await p.isDisabled("#receipt"));
});
test("a merchant link with another parameter cannot bypass restored limits", async (t) => {
	const { p } = await journey(t);
	await p.fill("#request", "Dinner only tomorrow at 7 pm under $42.15");
	await p.click("#studioLink");
	await p.goto(home + "?merchant=shop_oak_pine&utm=shop");
	await p.waitForSelector("#builder:visible");
	assert.match(await p.innerText("#peerPanel"), /42\.15/);
	await connect(p);
	await p.click("#removePeer");
	await p.waitForSelector("#run:enabled");
	assert.equal(await p.inputValue("#cap"), "4215");
	assert.ok(await p.isDisabled("#mandate"));
});
test("a pending or failed approved address never exposes default checkout before review", async (t) => {
	const { p } = await journey(t);
	const pending = Promise.withResolvers();
	await p.route(
		"**/links.json",
		async (r) => {
			await pending.promise;
			await r.fulfill({ json: {} });
		},
		{ times: 1 },
	);
	try {
		await p.goto(home + "?merchant=shop_oak_pine");
		await p
			.getByText("No active mandate", { exact: true })
			.waitFor({ state: "attached" });
		assert.ok((await p.isHidden("#run")) || (await p.isDisabled("#run")));
	} finally {
		pending.resolve();
	}
	await p.waitForSelector("#peerError:visible");
	assert.ok(await p.isHidden("#run"));
	assert.match(await p.innerText("#demoTab"), /new.*\$60/i);
	await p.click("#demoTab");
	await p.waitForSelector("#run:enabled");
	assert.ok(await p.isDisabled("#mandate"));
});
