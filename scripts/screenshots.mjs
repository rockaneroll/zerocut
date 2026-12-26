import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { serve } from "./server.mjs";

const dir = await mkdtemp(join(tmpdir(), "zerocut-"));
let stop, browser;
try {
	const base = await serve({
		after: (close) => {
			stop = close;
		},
	});
	browser = await chromium.launch();
	const gallery = [
		'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ZeroCut checkout screenshots</title>',
	];
	for (const width of [1280, 768, 390]) {
		const p = await browser.newPage({
			viewport: { width, height: width === 390 ? 844 : 800 },
			reducedMotion: "reduce",
		});
		p.setDefaultTimeout(5000);
		await p.route("**/*", (r) =>
			new URL(r.request().url()).origin === base ? r.continue() : r.abort(),
		);
		await p.goto(base);
		await p.click("#run");
		await p.waitForSelector("#receipt:enabled");
		const file = "checkout-" + width + ".png";
		await p.screenshot({ fullPage: true, path: join(dir, file) });
		await p.close();
		gallery.push(
			'<p><a href="' +
				file +
				'"><img style="max-width:100%" alt="Verified checkout at ' +
				width +
				' pixels" src="' +
				file +
				'"></a></p>',
		);
	}
	const index = join(dir, "index.html");
	await writeFile(index, gallery.join("\n") + "</html>");
	console.log(pathToFileURL(index).href);
} catch (error) {
	await rm(dir, { recursive: true, force: true });
	throw error;
} finally {
	await browser?.close();
	stop?.();
}
