import { actions, discover, parameters, type Listing } from "./discovery.ts";
import { local } from "./peer.ts";
import {
	candidates,
	evaluate,
	type Authorization,
	type Observer,
	type Controls,
} from "./runtime.ts";
import { money } from "./receipts.ts";
import type { Client } from "./model.ts";

export function requestLimits(text: string, current: Controls) {
	const walks: number[] = [];
	const amounts: number[] = [];
	const rest = text
		.replace(/\b(1,000|\d+)\s*(?:m|met(?:er|re)s?)\b/gi, (_, n: string) => {
			walks.push(Number(n.replace(",", "")));
			return " ";
		})
		.replace(/\b3[ -]hours?\b/gi, " ")
		.replace(
			/(?:\$\s*|\b(?:under|budget(?: of)?|usd)\s+\$?)(\d+(?:\.\d+)?)\b|\b(\d+(?:\.\d+)?)\s*(?:USD|dollars?)\b/gi,
			(_, prefix: string, suffix: string) => {
				amounts.push(Number(prefix ?? suffix) * 100);
				return " ";
			},
		);
	const cap = amounts[0] ?? current.cap;
	const maxDistanceMeters = walks[0] ?? current.maxDistanceMeters;
	if (
		/[\d$]/.test(rest) ||
		amounts.length > 1 ||
		walks.length > 1 ||
		![4500, 6000, 8000].includes(cap) ||
		![250, 500, 1000].includes(maxDistanceMeters)
	)
		return;
	const requireFree =
		/\b(?:no|avoid|reject|without|not)\b[^.,]*non[- ]?refundable|\b(?:free cancellation|refunds?) (?:is )?(?:required|mandatory|not optional)\b/i.test(
			text,
		);
	const optional =
		/\b(?:free )?cancellation (?:is )?optional\b|\bnon[- ]?refundable (?:is )?(?:ok|fine|acceptable|allowed)\b/i.test(
			text,
		);
	const cancellation = requireFree
		? "free"
		: optional
			? "optional"
			: /cancellation|refundable/i.test(text)
				? "free"
				: current.cancellation;
	return { cap, maxDistanceMeters, cancellation };
}

type Proposal = Awaited<ReturnType<typeof evaluate>>;
function approve({ bill, terms, id }: Proposal) {
	const dialog = document.getElementById("approval") as HTMLDialogElement;
	const info = document.getElementById("proposal") as HTMLElement;
	info.textContent = [
		bill.restaurant + " + " + bill.merchant,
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
	dialog.returnValue = "";
	return new Promise<boolean>((resolve) => {
		dialog.onclose = () => resolve(dialog.returnValue === "approve");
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
type Reply = { content?: unknown; tool_calls?: unknown };
function parse(data: unknown, messages: boolean) {
	const result = data as {
		choices?: { message: Reply }[];
		content?: {
			type: string;
			id?: string;
			name?: string;
			input?: unknown;
			text?: string;
		}[];
	};
	if (messages) {
		if (!Array.isArray(result.content)) throw Error();
		const calls = result.content.filter((x) => x.type === "tool_use");
		const first = calls[0];
		if (calls.length > 1) throw Error();
		return {
			text: result.content.find((x) => x.type === "text")?.text,
			call: first && { id: first.id, name: first.name, args: first.input },
			assistant: { role: "assistant", content: result.content },
		};
	}
	const reply = result.choices?.[0]?.message;
	if (!reply) throw Error();
	const calls = reply.tool_calls;
	if (calls != null && (!Array.isArray(calls) || calls.length > 1))
		throw Error();
	const first = Array.isArray(calls) ? calls[0] : undefined;
	if (
		first &&
		(first.type !== "function" || typeof first.function?.arguments !== "string")
	)
		throw Error();
	return {
		text: reply.content,
		call: first && {
			id: first.id,
			name: first.function.name,
			args: JSON.parse(first.function.arguments),
		},
		assistant: {
			role: "assistant",
			content: reply.content ?? null,
			tool_calls: calls,
		},
	};
}
export async function concierge(
	text: string,
	client: Client | undefined,
	auth: Authorization,
	peer: Listing | undefined,
	emit: Observer,
) {
	const catalog = await discover(local);
	const { graph } = catalog;
	const { dinner, first, alternative } = candidates(catalog, auth.plan, peer);
	let proposal: Proposal | undefined;
	const review = async () =>
		(proposal ??= await evaluate(emit, catalog, auth, peer));
	let decision: "cancelled" | "verified" | undefined;
	async function propose() {
		const selected = await review();
		if (!(await approve(selected))) {
			decision = "cancelled";
			return { ok: false, cancelled: true };
		}
		const result = await selected.commit();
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
		} catch {
			break;
		}
		if (decision === "cancelled") return "Booking cancelled. No charge.";
		const { call, assistant } = reply;
		if (!call) {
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
				output = { dinner, first, alternative };
				break;
			case "evaluate_offers": {
				const { bill, conflict } = await review();
				output = { bill, conflict };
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
		"Model unavailable or invalid action. Local simulation found " +
		fallback.bill.merchant +
		" at " +
		money(fallback.terms.total) +
		". No booking. Use Run demo to simulate checkout."
	);
}
