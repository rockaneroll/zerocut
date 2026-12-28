import { type Details, kit } from "./builder.ts";
import { merchantQuote } from "./peer.ts";
import { money } from "./receipts.ts";

export const storeHeaders =
	"  Content-Security-Policy: default-src 'none'; base-uri 'none'; object-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'; form-action 'none'\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n";

const css = `body{background:#f5f3ed;color:#211d1d;font:1rem/1.5 system-ui,sans-serif;margin:0 auto;padding:8vh 5%;max-width:36rem}
main{background:#fffef9;border-top:5px solid;padding:clamp(1rem,5vw,2rem);border-bottom:1px dashed}
h1{font:400 clamp(2.1rem,7vw,4rem)/1.05 Georgia,serif;margin:1rem 0 2rem;letter-spacing:-.04em;overflow-wrap:anywhere}
h2{font-size:1rem;margin-top:2rem}
small,strong{font:600 0.85rem/1.4 monospace;letter-spacing:.06em;text-transform:uppercase}
p{padding-top:1rem;border-top:1px solid #d2cfc9}
strong{display:block;color:#185534;font-size:1.6rem}
nav{display:flex;flex-wrap:wrap;gap:.75rem}
a{color:inherit;padding:.35rem 0;text-underline-offset:.22rem}
`;

// The kit validator restricts names to plain text. Escape the remaining HTML entity delimiter.
export function storefront(input: Details) {
	const base = kit(input);
	const manifest = JSON.parse(base["agent-manifest.json"] ?? "");
	const network = manifest.networks[0].hocon.slice(2);
	const node = JSON.parse(base[network] ?? "").metadata.merchant;
	const label =
		node.category === "restaurant"
			? "Restaurant"
			: node.category === "service"
				? "Local service"
				: "Parking";
	const title = manifest.brand as string;
	const escaped = title.replaceAll("&", "&amp;");
	const price = money(node.price);
	const terms =
		(node.cancellation === "free" ? "Free cancellation" : "Non-refundable") +
		(node.distanceMeters ? " · " + node.distanceMeters + " m from dinner" : "");
	const html = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; object-src 'none'; script-src 'self'; style-src 'self'; img-src data:; form-action 'none'">
<title>${escaped} · Local offer</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="./store.css">
<script defer src="./webmcp.js"></script>
</head><body>
<main>
<small>${label} / Local offer</small>
<h1>${escaped}</h1>
<strong>${price} USD</strong>
<p>${terms}</p>
<p>Simulated quote only. No reservation or charge.</p>
</main>
<h2>Read the offer</h2>
<nav aria-label="Public files">
<a href="./agent-manifest.json">Manifest</a>
<a href="./${network}">Network</a>
<a href="./pricing.json">Pricing</a>
<a href="./links.json">Links</a>
<a href="./webmcp.js">WebMCP</a>
</nav>
</body></html>
`;
	const files: Record<string, string> = {
		...base,
		_headers: base._headers + storeHeaders,
		"index.html": html,
		"store.css": css,
	};
	return {
		base,
		files,
		title,
		price,
		label,
		terms,
		id: manifest.networks[0].name as string,
	};
}
export const storefrontFiles = (input: Details) => storefront(input).files;

export async function verifyStore(files: File[]) {
	if (files.length !== 8 || files.some((f) => !f.size || f.size > 32768))
		throw Error("Invalid storefront");
	const entries = new Map(files.map((file) => [file.name, file]));
	const quote = await merchantQuote(async (name) =>
		JSON.parse((await entries.get(name)?.text()) ?? ""),
	);
	const expected = storefrontFiles({
		name: quote.name,
		category: quote.category,
		price: (quote.price / 100).toFixed(2),
		cancellation: quote.cancellation,
		distance:
			quote.category === "restaurant"
				? undefined
				: String(quote.distanceMeters),
	});
	for (const [name, text] of Object.entries(expected)) {
		const file = entries.get(name);
		const bytes = new TextEncoder().encode(text);
		if (!file || file.size !== bytes.length)
			throw Error("Incomplete storefront");
		const actual = new Uint8Array(await file.arrayBuffer());
		if (!actual.every((byte, i) => byte === bytes[i]))
			throw Error("Changed file");
	}
	return quote;
}
