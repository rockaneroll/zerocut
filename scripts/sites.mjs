import { slots, lesson } from "../src/hours.ts";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { storeHeaders } from "../src/storefront.ts";
import { kit } from "../src/builder.ts";
import { validateManifest, binding, discover } from "../src/discovery.ts";
import { merchantQuote, studio } from "../src/peer.ts";
import { serve } from "./server.mjs";

const demo = "http://127.0.0.1:4173",
	localShop = "http://127.0.0.1:4174";
const read = (path) => readFile(path, "utf8");
const load = (folder) => async (file) =>
	JSON.parse(await read(join(folder, file)));

export async function storefront(folder, home) {
	const files = kit({
		name: studio.name,
		category: studio.category,
		price: (studio.price / 100).toFixed(2),
		cancellation: studio.cancellation,
		distance: String(studio.distanceMeters),
	});
	const quote = await merchantQuote(async (file) => JSON.parse(files[file]));
	files._headers += storeHeaders;
	files["index.html"] = (await read("merchant/index.html"))
		.replace(
			"{{schedule}}",
			"Simulated · " +
				quote.distanceMeters +
				" m walk. " +
				slots +
				" " +
				lesson,
		)
		.replace("{{checkout}}", home + "/?merchant=" + quote.id)
		.replace("{{price}}", (quote.price / 100).toFixed(2));
	files["style.css"] = await read("merchant/style.css");
	for (const [name, data] of Object.entries(files))
		await writeFile(join(folder, name), data, { flag: "wx" });
	return quote.id;
}
export async function buildSites(dir, home, shop) {
	const checkout = join(dir, "checkout"),
		merchant = join(dir, "merchant");
	const site = await load("dist")("agent-manifest.json");
	if (
		home === shop ||
		![home, shop].every(
			(s) => typeof s === "string" && s.startsWith("https://"),
		)
	)
		throw Error("Choose two distinct HTTPS origins");
	for (const origin of [home, shop])
		validateManifest({ ...site, allowed_peers: [origin] });
	const manifest = { ...site, allowed_peers: [shop] };
	await mkdir(dir);
	try {
		await mkdir(merchant);
		const id = await storefront(merchant, home);
		const links = {
			version: 1,
			networks: { dowhat: { merchant: shop + "/" + id } },
		};
		binding(manifest, links);
		await cp("dist", checkout, { recursive: true });
		const headers = (await read(join(checkout, "_headers"))).replaceAll(
			localShop,
			shop,
		);
		if (
			!headers.includes("connect-src") ||
			!headers.includes(" " + shop + ";") ||
			!headers.includes(" " + shop + "\n") ||
			headers.includes("127.0.0.1")
		)
			throw Error("Inconsistent peer policy");
		await writeFile(join(checkout, "_headers"), headers);
		for (const [file, data] of [
			["agent-manifest.json", manifest],
			["links.json", links],
		])
			await writeFile(
				join(checkout, file),
				JSON.stringify(data, null, 2) + "\n",
			);
		await discover(load(checkout));
		await merchantQuote(load(merchant), id);
		return { checkout, merchant };
	} catch (error) {
		await rm(dir, { recursive: true, force: true });
		throw error;
	}
}
if (import.meta.main) {
	const [home, shop] = process.argv.slice(2);
	const tmp = await mkdtemp(join(tmpdir(), "zerocut-sites-"));
	try {
		if (home === "--preview") {
			await storefront(tmp, demo);
			console.log(
				await serve(undefined, { root: tmp, production: true, port: 4174 }),
			);
		} else {
			const result = await buildSites(join(tmp, "sites"), home, shop);
			console.log("Checkout", result.checkout);
			console.log("Merchant", result.merchant);
		}
	} catch {
		await rm(tmp, { recursive: true, force: true });
		console.error(
			home === "--preview"
				? "Check the storefront templates and availability of port 4174."
				: "Provide separate HTTPS origins for checkout and merchant, without paths or trailing slashes.",
		);
		process.exitCode = 1;
	}
}
