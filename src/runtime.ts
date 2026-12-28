import { available, closed, nextEvening } from "./hours.ts";
import {
	nightOut,
	diff,
	verifyMandate,
	type Mandate,
	type Plan,
	type Terms,
	type Violation,
} from "./core/mandate.ts";
import { refresh, confirmTerms, QuoteConflict } from "./refresh.ts";
import type { Intent } from "./intent.ts";
import { comparison } from "./core/ledger.ts";
import { session, verifyReceipt } from "./core/settlement.ts";
import { local, canContact, studio, approvedMerchant } from "./peer.ts";
import {
	exact,
	validateManifest,
	pages,
	discover,
	parameters,
	type Listing,
} from "./discovery.ts";

type Outcome = Awaited<
	ReturnType<Awaited<ReturnType<typeof session>>["submit"]>
>;
type Conflict = { decision: string; violations: Violation[] };
type Catalog = Awaited<ReturnType<typeof discover>>;
export type Telemetry =
	| { kind: "discovery"; catalog: Catalog }
	| { kind: "mandate"; mandate: Mandate }
	| { kind: "quote"; node: Listing; quote: Terms; body: unknown }
	| { kind: "blocked"; conflict: Conflict }
	| { kind: "reroute"; node: Listing }
	| {
			kind: "settled";
			outcome: Extract<Outcome, { ok: true }>;
			key: JsonWebKey;
			bill: Bill;
	  };
export type Controls = {
	cap: number;
	cancellation: string;
	maxDistanceMeters: number;
};
const defaults = { cap: 6000, cancellation: "free", maxDistanceMeters: 500 };
export async function authorize(
	controls: Controls = defaults,
	peer?: Listing,
	draft?: Intent,
	address?: string,
	snapshot?: Catalog,
) {
	const chosen =
		peer && (!draft?.single || peer.category === "restaurant")
			? structuredClone(peer)
			: undefined;
	if (chosen && address) await refresh(chosen, address);
	const s = await session();
	const now = Math.floor(Date.now() / 1000);
	const schedule = nightOut(now);
	const starts = draft?.starts ?? nextEvening(schedule.starts);
	if (!available(starts)) throw Error(closed);
	const plan = {
		...schedule,
		starts,
		ends: starts + 10800,
		...controls,
		...(chosen
			? {
					selection: {
						id: chosen.id,
						price: chosen.price,
						category: chosen.category,
						cancellation: chosen.cancellation,
						distanceMeters: chosen.distanceMeters,
					},
				}
			: {}),
		items: draft?.single
			? ["dinner"]
			: ["dinner", peer?.category === "parking" ? "parking" : "service"],
	};
	const mandate = await s.compile(plan);
	if (!(await verifyMandate(s.holder, mandate)))
		throw Error("Unverified mandate");
	return {
		s,
		plan,
		mandate,
		snapshot,
		async recheck(terms: Terms) {
			if (snapshot) {
				const current = await discover(local).catch(() => undefined);
				if (!exact(snapshot, current))
					throw new QuoteConflict([
						{
							rule: "CATALOG",
							expected: "Reviewed local offers",
							observed: current ? "Changed local offers" : "Unavailable",
						},
					]);
			}
			if (chosen && address) await refresh(chosen, address, terms);
			else if (snapshot) {
				try {
					const approved = await approvedMerchant();
					if (approved.name !== studio.id) throw Error();
					await refresh(studio, approved.merchant);
				} catch {
					throw new QuoteConflict([
						{
							rule: "CATALOG",
							expected: "Reviewed studio offer",
							observed: "Changed or unavailable",
						},
					]);
				}
			}
		},
	};
}
export type Authorization = Awaited<ReturnType<typeof authorize>>;
export function candidates(
	catalog: Catalog,
	controls: Controls,
	peer?: Listing,
) {
	const { first, prepaid, standard } = catalog;
	const dinner = peer?.category === "restaurant" ? peer : catalog.dinner;
	const alternative =
		peer && peer.category !== "restaurant"
			? peer
			: controls.cancellation === "optional"
				? prepaid
				: standard;
	return {
		dinner,
		first:
			peer && peer.category !== "restaurant" && !exact(peer, studio)
				? undefined
				: first,
		alternative,
	};
}
function ledger(dinner: Listing, node: Listing) {
	return {
		...comparison(dinner.price, node === dinner ? 0 : node.price),
		restaurant: dinner.name,
		merchant: node === dinner ? "" : node.name,
		distance: node.distanceMeters,
		category: node.category,
		cancellation: node.cancellation,
	};
}
export type Bill = ReturnType<typeof ledger>;
export async function previewBill(controls: Controls, peer?: Listing) {
	const { dinner, alternative } = candidates(
		await discover(local),
		controls,
		peer,
	);
	return ledger(dinner, alternative);
}
export class Declined extends Error {}
export type Observer = (e: Telemetry) => void | Promise<void>;
export async function run(
	emit: Observer = () => {},
	peer?: Listing,
	prepared?: Authorization,
) {
	const catalog = await discover(local);
	const plan = await evaluate(
		emit,
		catalog,
		prepared ?? (await authorize(defaults, peer)),
		peer,
	);
	return plan.commit();
}
function quoteTerms(
	plan: Plan,
	dinner: Listing,
	node: Listing,
	now: number,
): Terms {
	const single = plan.items.length === 1;
	const fee = dinner.fee + (single ? 0 : node.fee);
	const { items, starts, ends, currency } = plan;
	return {
		items: single ? ["dinner"] : [items[0] ?? "dinner", node.category],
		starts,
		ends,
		currency,
		restaurant: dinner.id,
		node: node.id,
		dinner: dinner.price,
		...(single
			? {}
			: node.category === "parking"
				? { parking: node.price }
				: { service: node.price }),
		fee,
		total: dinner.price + (single ? 0 : node.price) + fee,
		cancellation: dinner.cancellation === "free" ? node.cancellation : "none",
		distanceMeters: Math.max(dinner.distanceMeters, node.distanceMeters),
		validFrom: now,
		validUntil: now + 60,
	};
}
export async function compareWorkshops(draft: Intent, named = false) {
	if (!available(draft.starts)) throw Error(closed);
	const address = await approvedMerchant();
	if (address.name !== studio.id) throw new Declined();
	const [catalog, published] = await Promise.all([
		discover(local),
		refresh(studio, address.merchant),
	]);
	const now = Math.floor(Date.now() / 1000);
	const plan = {
		...nightOut(now),
		starts: draft.starts,
		ends: draft.starts + 10800,
		items: ["dinner", "service"],
		cap: draft.cap,
		cancellation: draft.cancellation,
		maxDistanceMeters: draft.maxDistanceMeters,
	};
	const rows = (
		named
			? [published]
			: [
					catalog.first,
					catalog.standard,
					...(draft.cancellation === "optional" ? [catalog.prepaid] : []),
					published,
				]
	).map((node) => {
		const terms = quoteTerms(plan, catalog.dinner, node, now);
		return { node, terms, issues: diff(plan, terms, now) };
	});
	const best = rows
		.filter((row) => !row.issues.length)
		.sort(
			(a, b) =>
				a.terms.total - b.terms.total ||
				a.terms.distanceMeters - b.terms.distanceMeters,
		)[0];
	return {
		catalog,
		rows,
		best: best?.node,
		address: best?.node === published ? address.merchant : undefined,
	};
}
export async function evaluate(
	emit: Observer,
	catalog: Catalog,
	{ s, plan, mandate, recheck }: Authorization,
	peer?: Listing,
) {
	const now = Math.floor(Date.now() / 1000);
	const { dinner, first, alternative } = candidates(catalog, plan, peer);
	await emit({ kind: "discovery", catalog: structuredClone(catalog) });
	await emit({ kind: "mandate", mandate: structuredClone(mandate) });
	let conflict: Conflict = { decision: "NONE", violations: [] };
	const single = plan.items.length === 1;
	for (const node of single
		? [dinner]
		: first
			? [first, alternative]
			: [alternative]) {
		if (conflict.violations.length)
			await emit({ kind: "reroute", node: structuredClone(node) });
		const terms = quoteTerms(plan, dinner, node, now);
		const offer = await s.offer(mandate, terms);
		await emit(
			structuredClone({
				kind: "quote" as const,
				node,
				quote: terms,
				body: offer.body,
			}),
		);
		const violations = diff(plan, terms, Math.floor(Date.now() / 1000));
		if (violations.length) {
			conflict = { decision: "DECLINE", violations };
			await emit({ kind: "blocked", conflict: structuredClone(conflict) });
			if (
				!conflict.violations.every((v) =>
					[
						"SURGE",
						"CANCELLATION",
						"BUDGET",
						"DISTANCE",
						"ITEMS",
						"MERCHANT",
						"ITEM_PRICE",
						"WALK",
					].includes(v.rule),
				)
			)
				throw Error("Authorization declined");
			continue;
		}
		const bill = ledger(dinner, node);
		return {
			bill,
			conflict,
			terms,
			id: mandate.claims.jti,
			async commit(change = "") {
				await recheck?.(terms);
				confirmTerms(node, terms, change);
				const outcome = await s.submit(mandate, offer);
				if (!outcome.ok) throw Error("Offer no longer valid");
				for (const receipt of outcome.receipts)
					if (!(await verifyReceipt(s.node, receipt, mandate.claims.jti)))
						throw Error("Invalid receipt");
				await emit({
					kind: "settled",
					bill,
					outcome: structuredClone(outcome),
					key: await crypto.subtle.exportKey("jwk", s.node),
				});
				return {
					total: outcome.total,
					verified: true,
					conflict,
					node: node.id,
				};
			},
		};
	}
	throw new Declined("No compliant offer");
}

export const registeredTool = {
	name: "zerocut_night_out",
	description:
		"Simulate a three-hour dinner and print workshop request under $60 with free cancellation. No real charges.",
	inputSchema: parameters,
	annotations: { readOnlyHint: true },
	async execute(input: Record<string, unknown>) {
		if (
			!input ||
			typeof input !== "object" ||
			Array.isArray(input) ||
			Object.keys(input).length
		)
			throw Error("Expected an empty object");
		return { content: [{ type: "text", text: JSON.stringify(await run()) }] };
	},
};
type Context = { registerTool: (tool: typeof registeredTool) => unknown };
const doc = globalThis.document as Document & { modelContext?: Context };
const nav = navigator as Navigator & { modelContext?: Context };
const registry = new Map<string, typeof registeredTool>();
const fallback = {
	registerTool: (tool: typeof registeredTool) => registry.set(tool.name, tool),
	tools: registry,
};
export let modelContext: Context =
	doc?.modelContext ?? nav.modelContext ?? fallback;
try {
	await modelContext.registerTool(registeredTool);
} catch {
	fallback.registerTool(registeredTool);
	modelContext = fallback;
}
if (
	doc &&
	doc.modelContext !== modelContext &&
	Object.getOwnPropertyDescriptor(doc, "modelContext")?.configurable !==
		false &&
	Object.isExtensible(doc)
) {
	Object.defineProperty(doc, "modelContext", {
		value: modelContext,
		configurable: true,
	});
}

// Only a configured caller can request the built-in simulation. No tab state crosses this boundary.
let responding = false;
const seen = new Set<string>();
function studioOpener(source: MessageEventSource | null, origin: string) {
	try {
		return (
			location.origin === pages.origin &&
			origin === pages.origin &&
			source &&
			source === window.opener &&
			source !== window &&
			window.opener.location.href === pages.merchant &&
			location.origin + location.pathname === pages.checkout
		);
	} catch {
		return false;
	}
}
let challenge = "";
if (globalThis.window && studioOpener(window.opener, location.origin)) {
	challenge = crypto.randomUUID();
	window.opener.postMessage(
		{ name: registeredTool.name, challenge },
		pages.origin,
	);
}
globalThis.window?.addEventListener("message", async (event) => {
	const { data, origin, source } = event;
	if (
		responding ||
		!event.isTrusted ||
		(location.origin === pages.origin
			? !studioOpener(source, origin) || !challenge || data?.id !== challenge
			: window === parent ||
				source !== parent ||
				seen.has(data?.id) ||
				seen.size >= 256) ||
		!source ||
		!data ||
		data.name !== registeredTool.name ||
		typeof data.id !== "string" ||
		!/^[a-zA-Z0-9_-]{1,64}$/.test(data.id)
	)
		return;
	responding = true;
	try {
		const site = validateManifest(await local("agent-manifest.json"));
		const approved = () =>
			location.origin === pages.origin
				? studioOpener(source, origin) &&
					site.allowed_peers.length === 1 &&
					site.allowed_peers[0] === pages.origin
				: canContact(origin, site.allowed_peers);
		if (!approved()) return;
		challenge = "";
		seen.add(data.id);
		const reply = await registeredTool.execute(data.input);
		const text = reply.content[0]?.text;
		if (text && approved())
			source.postMessage(
				{ id: data.id, result: JSON.parse(text) },
				{ targetOrigin: origin },
			);
	} catch {
		// Never expose diagnostics or credentials to callers.
	} finally {
		responding = false;
	}
});
