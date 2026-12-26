import {
	nightOut,
	verifyMandate,
	type Mandate,
	type Terms,
	type Violation,
} from "./core/mandate.ts";
import { session, verifyReceipt } from "./core/settlement.ts";
import { local, canContact } from "./peer.ts";
import {
	validateManifest,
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
	  };
export async function run(
	emit: (e: Telemetry) => void | Promise<void> = () => {},
	peer?: Listing,
) {
	const catalog = await discover(local);
	if (peer) {
		if (peer.category === "restaurant") catalog.dinner = structuredClone(peer);
		else catalog.lots.splice(1, 1, structuredClone(peer));
	}
	const { dinner, lots } = catalog;
	await emit({ kind: "discovery", catalog: structuredClone(catalog) });
	const s = await session();
	const now = Math.floor(Date.now() / 1000);
	const plan = nightOut(now);
	if (peer?.category === "service") plan.items = ["dinner", "service"];
	const mandate = await s.compile(plan);
	if (!(await verifyMandate(s.holder, mandate)))
		throw Error("Unverified mandate");
	await emit({ kind: "mandate", mandate: structuredClone(mandate) });
	let conflict: Conflict = { decision: "NONE", violations: [] };
	for (const node of lots) {
		if (conflict.violations.length)
			await emit({ kind: "reroute", node: structuredClone(node) });
		const fee = dinner.fee + node.fee;
		const { items, starts, ends, currency } = plan;
		const terms: Terms = {
			items: [items[0] ?? "dinner", node.category],
			starts,
			ends,
			currency,
			restaurant: dinner.id,
			node: node.id,
			dinner: dinner.price,
			parking: node.price,
			fee,
			total: dinner.price + node.price + fee,
			cancellation: dinner.cancellation === "free" ? node.cancellation : "none",
			distanceMeters: node.distanceMeters,
			validFrom: now,
			validUntil: now + 60,
		};
		const offer = await s.offer(mandate, terms);
		await emit(
			structuredClone({
				kind: "quote" as const,
				node,
				quote: terms,
				body: offer.body,
			}),
		);
		const outcome = await s.submit(mandate, offer);
		if (!outcome.ok) {
			conflict = outcome.conflict;
			await emit({ kind: "blocked", conflict: structuredClone(conflict) });
			if (
				!conflict.violations.every((v) =>
					["SURGE", "CANCELLATION", "BUDGET", "DISTANCE", "ITEMS"].includes(
						v.rule,
					),
				)
			)
				throw Error("Authorization declined");
			continue;
		}
		for (const receipt of outcome.receipts)
			if (!(await verifyReceipt(s.node, receipt, mandate.claims.jti)))
				throw Error("Invalid receipt");
		await emit({
			kind: "settled",
			outcome: structuredClone(outcome),
			key: await crypto.subtle.exportKey("jwk", s.node),
		});
		return { total: outcome.total, verified: true, conflict, node: node.id };
	}
	throw Error("No compliant parking offer");
}

export const registeredTool = {
	name: "zerocut_night_out",
	description:
		"Simulate a three-hour dinner and parking request under $60 with free cancellation. No real charges.",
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
const doc = document as Document & { modelContext?: Context };
const nav = navigator as Navigator & { modelContext?: Context };
const registry = new Map<string, typeof registeredTool>();
const fallback = {
	registerTool: (tool: typeof registeredTool) => registry.set(tool.name, tool),
	tools: registry,
};
export let modelContext: Context =
	doc.modelContext ?? nav.modelContext ?? fallback;
try {
	await modelContext.registerTool(registeredTool);
} catch {
	fallback.registerTool(registeredTool);
	modelContext = fallback;
}
if (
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
window.addEventListener("message", async (event) => {
	const { data, origin, source } = event;
	if (
		responding ||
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
		if (!canContact(origin, site.allowed_peers)) return;
		const reply = await registeredTool.execute(data.input);
		const text = reply.content[0]?.text;
		if (text)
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
