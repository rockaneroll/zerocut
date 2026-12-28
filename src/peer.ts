import {
	binding,
	pages,
	router,
	exact,
	loopback,
	validateManifest,
	validateNetwork,
	type Listing,
} from "./discovery.ts";
import { requirement } from "./core/pricing.ts";

const limit = 32768;
export async function jsonResource(url: URL, requireCors = false) {
	const options: RequestInit & { targetAddressSpace?: string } = {
		credentials: "omit",
		redirect: "error",
		mode: "cors",
		referrerPolicy: "no-referrer",
		cache: "no-store",
		signal: AbortSignal.timeout(2500),
	};
	if (!loopback(url.hostname) && url.origin !== location.origin) {
		options.targetAddressSpace = "public";
		const request = new Request(url, options);
		if (
			!("targetAddressSpace" in request) ||
			request.targetAddressSpace !== "public"
		)
			throw Error("Public network restriction unavailable");
	}
	const response = await fetch(url, options);
	if (
		requireCors &&
		response.headers.get("access-control-allow-origin") !== "*"
	)
		throw Error("Missing public CORS");
	const type = response.headers
		.get("content-type")
		?.split(";")[0]
		?.trim()
		.toLowerCase();
	if (response.status !== 200 || !response.body || type !== "application/json")
		throw Error("Missing JSON resource");
	const reader = response.body.getReader();
	const decoder = new TextDecoder("utf-8", { fatal: true });
	let size = 0,
		text = "";
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > limit) throw Error("Network too large");
			text += decoder.decode(value, { stream: true });
		}
		return JSON.parse(text + decoder.decode());
	} finally {
		await reader.cancel();
	}
}
export const local = (file: string) =>
	jsonResource(new URL(file, import.meta.url));
export function canContact(origin: string, permitted: string[]) {
	return (
		permitted.includes(origin) &&
		origin !== location.origin &&
		(!loopback(new URL(origin).hostname) || loopback(location.hostname))
	);
}
export async function merchantQuote(
	load: (path: string) => Promise<unknown>,
	expected?: string,
): Promise<Listing> {
	const site = validateManifest(await load("agent-manifest.json"));
	const ref = site.networks[0];
	if (
		!ref ||
		site.networks.length !== 1 ||
		site.allowed_peers.length ||
		!ref.name.startsWith("shop_") ||
		(expected && expected !== ref.name)
	)
		throw Error("Unknown merchant");
	const node = validateNetwork(
		ref,
		await load(ref.hocon.slice(2)),
		exact(site.llm_router, router),
	);
	const merchant = node.metadata.merchant;
	if (
		!merchant ||
		merchant.name !== site.brand ||
		(merchant.category !== "restaurant" && !merchant.distanceMeters)
	)
		throw Error("Invalid quote");
	const pricing = await load("pricing.json");
	if (
		!exact(pricing, {
			x402Version: 2,
			resource: {
				url: "https://merchant.example/" + ref.name + "/quote",
				description: ref.description,
				mimeType: "application/json",
			},
			accepts: [requirement(merchant.price)],
		})
	)
		throw Error("Inconsistent pricing");
	return { ...merchant, id: ref.name };
}
export async function approvedMerchant() {
	const site = validateManifest(await local("agent-manifest.json"));
	const peer = binding(site, await local("links.json"));
	if (location.origin === pages.origin) {
		if (
			location.origin + location.pathname !== pages.checkout ||
			peer.merchant !== pages.merchant + studio.id
		)
			throw Error("Invalid site");
	} else if (!canContact(peer.origin, site.allowed_peers))
		throw Error("Invalid origin");
	return peer;
}
export const studio: Listing = {
	id: "shop_oak_pine",
	name: "Oak & Pine",
	category: "service",
	price: 1375,
	cancellation: "free",
	fee: 0,
	distanceMeters: 180,
};
export class ChangedOffer extends Error {
	readonly observed: Listing;
	constructor(observed: Listing) {
		super("Changed offer");
		this.observed = observed;
	}
}
export async function loadPeer(target: string, requireCors = false) {
	const peer = await approvedMerchant();
	if (target !== peer.merchant) throw Error("Unapproved peer");
	const quote = await merchantQuote(
		(file) => jsonResource(new URL(file, peer.merchant), requireCors),
		peer.name,
	);
	if (peer.name === studio.id && !exact(quote, studio))
		throw new ChangedOffer(quote);
	return quote;
}
