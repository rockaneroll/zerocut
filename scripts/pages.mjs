import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { discover, pages, quoteActions, router } from "../src/discovery.ts";
import { merchantQuote, studio } from "../src/peer.ts";
import { storefront } from "./sites.mjs";

const read = (dir, name) => readFile(join(dir, name), "utf8");
const load = (dir) => async (file) => JSON.parse(await read(dir, file));
const save = (dir, name, value) =>
	writeFile(join(dir, name), JSON.stringify(value, null, 2) + "\n");

async function protect(folder, site) {
	const checkout = site === pages.checkout;
	// A directory-wide checkout policy would also allow every nested studio asset.
	const files = (await readdir(folder, { recursive: true }))
		.map((file) => file.replaceAll("\\", "/"))
		.filter((file) => !file.startsWith("merchant/"))
		.sort();
	const assets = (extension) =>
		files.filter((file) => file.endsWith(extension)).map((file) => site + file);
	const connect = [...assets(".json"), "https://api.openai.com"];
	if (checkout)
		connect.push(
			...[
				"agent-manifest.json",
				studio.id + ".network.json",
				"pricing.json",
			].map((file) => pages.merchant + file),
			"https://api.anthropic.com",
			"https://openrouter.ai",
		);
	const policy = [
		"default-src 'none'",
		"base-uri 'none'",
		"object-src 'none'",
		"script-src " + assets(".js").join(" "),
		"style-src " + site + "style.css",
		"img-src data: " + assets(".svg").join(" "),
		"form-action 'none'",
		"connect-src " + connect.join(" "),
	].join("; ");
	const markup = (await read(folder, "index.html"))
		.replace(
			'<meta charset="utf-8">',
			'<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="' +
				policy +
				'">\n<meta name="referrer" content="no-referrer">',
		)
		.replace("<body>", "<body hidden>")
		.replace(
			/<script [^>]*><\/script>/,
			'<script type="module" src="./entry.js"></script>',
		);
	await writeFile(
		join(folder, "index.html"),
		checkout
			? markup.replace(
					"stays with local merchants.",
					'stays with local merchants. <a id="studioLink" href="' +
						pages.merchant +
						'" rel="noreferrer">Visit Oak &amp; Pine ↗</a>',
				)
			: markup.replace("Pair with dinner", "Pair with dinner at ZeroCut"),
	);
	await rm(join(folder, "_headers"));
}
export async function buildPages(dir) {
	const checkout = dir,
		merchant = join(dir, "merchant");
	await mkdir(dir);
	try {
		await cp("dist", checkout, { recursive: true });
		await rm(join(checkout, "studio.js"));
		await mkdir(merchant);
		const id = await storefront(merchant, pages.checkout.slice(0, -1));
		const manifest = await load(checkout)("agent-manifest.json");
		await save(checkout, "agent-manifest.json", {
			...manifest,
			allowed_peers: [pages.origin],
		});
		await save(checkout, "links.json", {
			version: 1,
			networks: { dowhat: { merchant: pages.merchant + id } },
		});
		await discover(load(checkout));
		const files = load(merchant);
		await save(merchant, "agent-manifest.json", {
			...(await files("agent-manifest.json")),
			llm_router: router,
			actions: quoteActions,
		});
		const network = id + ".network.json";
		await save(merchant, network, { ...(await files(network)), max_steps: 3 });
		await merchantQuote(files, studio.id);
		for (const file of [
			"entry.js",
			"studio.js",
			"discovery.js",
			"peer.js",
			"model.js",
			"core/pricing.js",
		])
			await cp(join("dist", file), join(merchant, file));
		await protect(checkout, pages.checkout);
		await protect(merchant, pages.merchant);
		return { checkout, merchant };
	} catch (error) {
		await rm(dir, { recursive: true, force: true });
		throw error;
	}
}
if (import.meta.main) await buildPages(process.argv[2] ?? "release");
