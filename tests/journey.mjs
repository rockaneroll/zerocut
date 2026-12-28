import { chromium } from "playwright";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildPages } from "../scripts/pages.mjs";
export const home = "https://rockaneroll.github.io/zerocut/";
export async function journey(t, width = 390) {
	const root = await mkdtemp(join(tmpdir(), "journey-"));
	const b = await chromium.launch();
	t.after(async () => {
		await b.close();
		await rm(root, { recursive: true, force: true });
	});
	const { checkout } = await buildPages(join(root, "pages"));
	const p = await b.newPage({
		viewport: { width, height: 844 },
		reducedMotion: "reduce",
	});
	p.setDefaultTimeout(5500);
	const visits = [];
	await p.route("**/*", async (route) => {
		const req = route.request();
		if (!req.url().startsWith(home)) return route.abort();
		const path = req.url().slice(home.length).split("?")[0];
		if (
			path.startsWith("merchant/") &&
			req.resourceType() === "fetch" &&
			!p.url().startsWith(home + "merchant/")
		)
			visits.push(path);
		const name = path.endsWith("/") || !path ? path + "index.html" : path;
		const body = await readFile(join(checkout, name));
		return route.fulfill({
			body,
			contentType: {
				json: "application/json",
				html: "text/html",
				js: "text/javascript",
				css: "text/css",
				svg: "image/svg+xml",
			}[name.split(".").at(-1)],
		});
	});
	await p.goto(home);
	await p.waitForSelector("#run:enabled");
	return { p, visits };
}
