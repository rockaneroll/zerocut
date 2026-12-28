import { actions, discover, parameters, type Listing } from "./discovery.ts";
import { local } from "./peer.ts";
import {
	candidates,
	evaluate,
	type Authorization,
	type Observer,
} from "./runtime.ts";
import { money } from "./receipts.ts";
import { parse, modelProblem, type Client } from "./model.ts";

type Proposal = Awaited<ReturnType<typeof evaluate>>;
function approve({ bill, terms, id }: Proposal, testPrice: boolean) {
	const dialog = document.getElementById("approval") as HTMLDialogElement;
	const info = document.getElementById("proposal") as HTMLElement;
	info.textContent = [
		bill.restaurant + (bill.merchant ? " + " + bill.merchant : ""),
		money(terms.total) +
			" total · " +
			terms.distanceMeters +
			" m · " +
			(terms.cancellation === "free" ? "Free cancellation" : "Non-refundable"),
		new Date(terms.starts * 1000).toLocaleString("en-US") + " · 3 hours",
		"Local simulation at " +
			location.origin +
			" · " +
			id.slice(0, 8) +
			" · No real charges.",
	].join("\n");
	const change = document.getElementById("change") as HTMLSelectElement;
	change.value = testPrice ? "price" : "";
	dialog.returnValue = "";
	return new Promise<string | undefined>((resolve) => {
		dialog.onclose = () =>
			resolve(dialog.returnValue === "approve" ? change.value : undefined);
		dialog.showModal();
	});
}
const descriptions: Record<string, string> = {
	read_offers: "Read merchant offers for the selected basket, in USD cents.",
	evaluate_offers:
		"Compare signed limits, reject conflicts and select a compliant offer.",
	propose_booking:
		"Ask the visitor to confirm the selected simulated booking. Only the visitor can approve.",
};
type Message = {
	role: string;
	content: unknown;
	tool_call_id?: string;
	tool_calls?: unknown;
};
export async function concierge(
	text: string,
	client: Client | undefined,
	auth: Authorization,
	peer: Listing | undefined,
	emit: Observer,
	testPrice = false,
) {
	const catalog = auth.snapshot ?? (await discover(local));
	const { graph } = catalog;
	const { dinner, first, alternative } = candidates(catalog, auth.plan, peer);
	let proposal: Proposal | undefined;
	const review = async () =>
		(proposal ??= await evaluate(emit, catalog, auth, peer));
	let decision: "cancelled" | "verified" | undefined;
	async function propose() {
		const selected = await review();
		const change = await approve(selected, testPrice);
		if (change === undefined) {
			decision = "cancelled";
			return { ok: false, cancelled: true };
		}
		const result = await selected.commit(change);
		decision = "verified";
		return { ok: true, total: result.total, verified: true };
	}
	if (!client) {
		await propose();
		return (
			"Local simulation · " +
			(decision === "verified"
				? "Receipt verified."
				: "Booking cancelled. No charge.")
		);
	}
	const history: Message[] = [{ role: "user", content: text }];
	let agent = graph.tools[0];
	const seen = new Set<string>();
	const mode = client.messages;
	let problem = "Invalid model action. Check tool support.";
	for (let step = 0; step < graph.max_steps && agent; step++) {
		const tools = [...actions.agentTools, ...agent.tools].map((name) => {
			const description =
				descriptions[name] ?? graph.tools[1]?.function.description;
			return mode
				? { name, description, input_schema: parameters }
				: { type: "function", function: { name, description, parameters } };
		});
		const system =
			agent.instructions +
			"\nSigned limits in USD cents and meters: " +
			JSON.stringify(auth.plan);
		let reply: ReturnType<typeof parse>;
		try {
			reply = parse(
				await client.ask({
					max_tokens: 500,
					tools,
					...(mode
						? { system, messages: history }
						: { messages: [{ role: "system", content: system }, ...history] }),
				}),
				mode,
			);
		} catch (error) {
			problem = modelProblem(error);
			break;
		}
		if (decision === "cancelled") return "Booking cancelled. No charge.";
		const { call, assistant } = reply;
		if (!call) {
			if (
				proposal &&
				!decision &&
				typeof reply.text === "string" &&
				reply.text.trim()
			) {
				// A checked offer can go to the visitor even when the model stops at a summary.
				if (
					/\b(?:book|reserve)\b/i.test(text) &&
					!/\?|\b(?:compare|suggest)\b/i.test(text)
				) {
					await propose();
					break;
				}
				return (
					"Verified offer · " +
					money(proposal.terms.total) +
					" total. No booking."
				);
			}
			if (typeof reply.text === "string" && reply.text.trim())
				return "Model suggestion · " + reply.text.slice(0, 1500);
			break;
		}
		if (
			decision ||
			typeof call.id !== "string" ||
			!call.id ||
			seen.has(call.id) ||
			!call.args ||
			typeof call.args !== "object" ||
			Array.isArray(call.args) ||
			Object.keys(call.args).length
		)
			break;
		seen.add(call.id);
		let output: unknown;
		switch (call.name) {
			case "planner":
				if (!agent.tools.includes("planner")) break;
				agent = graph.tools[1];
				output = { delegated: true };
				break;
			case "read_offers":
				output =
					auth.plan.items.length === 1
						? { dinner }
						: { dinner, first, alternative };
				break;
			case "evaluate_offers": {
				const { bill, conflict, terms } = await review();
				output = {
					selected: {
						node: terms.node,
						total: terms.total,
						cancellation: terms.cancellation,
					},
					bill,
					rejected: conflict,
				};
				break;
			}
			case "propose_booking":
				output = await propose();
				break;
			default:
				output = undefined;
		}
		if (!output) break;
		const content = JSON.stringify(output);
		history.push(
			assistant,
			mode
				? {
						role: "user",
						content: [{ type: "tool_result", tool_use_id: call.id, content }],
					}
				: { role: "tool", tool_call_id: call.id, content },
		);
	}
	if (decision === "verified") return "Local simulation · Receipt verified.";
	if (decision === "cancelled") return "Booking cancelled. No charge.";
	const fallback = await review();
	return (
		problem +
		" Local simulation found " +
		(fallback.bill.merchant || fallback.bill.restaurant) +
		" at " +
		money(fallback.terms.total) +
		". No booking. Choose Review locally to confirm without a model."
	);
}
