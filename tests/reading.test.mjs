import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { serve } from "../scripts/server.mjs";
for (const width of [390, 768, 1280])
	test(
		"headings, draft receipts, explanations and merchant guidance at " + width,
		async (t) => {
			const origin = await serve(t),
				b = await chromium.launch();
			t.after(() => b.close());
			const p = await b.newPage({
				viewport: { width, height: 800 },
				reducedMotion: "reduce",
			});
			p.setDefaultTimeout(4000);
			const errors = [];
			p.on("console", (m) => {
				if (m.type() === "error") errors.push(m.text());
			});
			p.on("pageerror", (e) => errors.push(e.message));
			await p.goto(origin);
			await p.waitForSelector("#run:enabled");
			async function headings() {
				const title = p.locator("#demo h1");
				assert.equal(await title.count(), 1);
				assert.ok(await title.isVisible());
				assert.equal(
					(await title.innerText()).replace(/\s+/g, " "),
					"One night. Zero surprises.",
				);
				assert.ok(await p.isVisible(".intro #plan"));
				const [headline, ...words] = await p
					.locator("#demo h1, #demo h1 span")
					.evaluateAll((ns) =>
						ns.map((n) => {
							const {
								fontFamily,
								fontStyle,
								fontSize,
								fontWeight,
								letterSpacing,
							} = getComputedStyle(n);
							return {
								fontFamily,
								fontStyle,
								fontSize,
								fontWeight,
								letterSpacing,
							};
						}),
					);
				assert.equal(headline.fontStyle, "normal");
				assert.equal(words.length, 2);
				for (const word of words) assert.deepEqual(headline, word);
				assert.ok(
					await p
						.locator("#run")
						.evaluate((n) => n.getBoundingClientRect().bottom <= innerHeight),
				);
				assert.equal(
					await p.evaluate(
						() => document.documentElement.scrollWidth - innerWidth,
					),
					0,
				);
			}
			await headings();
			assert.doesNotMatch(await p.innerText(".sheets"), /\$72\.00|\$52\.00/);
			assert.equal(await p.isVisible("#seal"), false);
			await p.click("#run");
			await p.waitForSelector("#receipt:enabled");
			for (const id of ["stamp", "seal"]) {
				await p.click("#" + id);
				const visible = await p.innerText("#detail");
				for (const text of id === "stamp"
					? [
							"Expected",
							"Observed",
							"$20.00",
							"$60.00",
							"$72.00",
							"Non-refundable",
						]
					: ["$0.01", "$51.99", "$52.00", "verified"])
					assert.ok(visible.includes(text), text);
				assert.ok(!visible.includes('signature":'));
				assert.equal(await p.isVisible("#detail pre"), false);
				await p.getByText("Technical details", { exact: true }).click();
				assert.ok(await p.isVisible("#detail pre"));
				const json = JSON.parse(await p.innerText("#detail pre"));
				if (id === "stamp") assert.ok(json.violations.length >= 3);
				else assert.equal(json.receipts.length, 2);
				await p.keyboard.press("Escape");
			}
			await p.click("#builderTab");
			assert.doesNotMatch(await p.innerText("footer"), /verified|receipt/i);
			assert.match(await p.innerText("footer"), /builder|merchant/i);
			const hint = async () => p.innerText("#kitHint");
			assert.match(await hint(), /name.*price/i);
			assert.ok(await p.isDisabled("#useKit"));
			for (const id of ["business", "price"])
				assert.match(
					await p.getAttribute("#" + id, "placeholder"),
					/example|e\.g\./i,
				);
			await p.fill("#business", "Market Square");
			assert.match(await hint(), /price/i);
			await p.fill("#price", "0");
			assert.ok(await p.isDisabled("#useKit"));
			assert.match(await hint(), /0\.01/);
			await p.fill("#price", "12.25");
			await p.selectOption("#category", "parking");
			await p.click("#useKit");
			await p.waitForSelector("#run:enabled");
			await headings();
			assert.match(await p.innerText("#activity"), /parking/i);
			assert.match(
				await p.innerText("#plan"),
				/parking.*Market Square.*under \$60/i,
			);
			assert.doesNotMatch(await p.innerText("#plan"), /workshop/i);
			assert.match(await p.innerText("#direct"), /estimate|preview/i);
			await p.click("#run");
			await p.waitForSelector("#receipt:enabled");
			assert.match(await p.innerText("#direct"), /50\.25/);
			assert.deepEqual(errors, []);
		},
	);

test("the blocked stamp explains both rejected offers in order when neither qualifies", async (t) => {
	const origin = await serve(t),
		b = await chromium.launch();
	t.after(() => b.close());
	const p = await b.newPage({
		viewport: { width: 390, height: 844 },
		reducedMotion: "reduce",
	});
	p.setDefaultTimeout(4000);
	await p.goto(origin);
	await p.selectOption("#cap", "4500");
	await p.click("#run");
	await p.waitForSelector("#problem:visible");
	await p.click("#stamp");
	const tables = await p.locator("#plain table").allInnerTexts();
	assert.equal(tables.length, 2);
	assert.match(tables[0], /Central Press/);
	assert.match(tables[0], /\$72\.00/);
	assert.match(tables[0], /\$20\.00/);
	assert.match(tables[1], /Harbor Press/);
	assert.match(tables[1], /\$52\.00/);
	for (const text of tables) assert.match(text, /\$45\.00/);
	assert.equal(await p.isVisible("#payload"), false);
	await p.click("#technical");
	assert.equal(JSON.parse(await p.innerText("#payload")).offers.length, 2);
});
