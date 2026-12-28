import { slots, lesson } from "./hours.ts";
import {
	exact,
	parameters,
	router,
	validateNetwork,
	validateManifest,
} from "./discovery.ts";
import { modelProblem, parse, query } from "./model.ts";
import { local, merchantQuote, studio } from "./peer.ts";
const get = (id: string) => document.getElementById(id) as HTMLInputElement;
const desk = get("studioDesk"),
	key = get("studioKey"),
	clear = get("clearKey"),
	send = get("answer"),
	output = get("terms");
const tool = {
	name: "read_quote",
	description:
		"Read the published workshop price in USD cents and cancellation terms.",
	parameters,
};
let saved = "";
get("askStudio").hidden = false;
const script = document.createElement("script");
script.src = "./webmcp.js";
document.head.append(script);
desk.onbeforetoggle = () => {
	key.value = "";
};
function configure(value: string) {
	saved = value;
	key.value = "";
	clear.disabled = !saved;
	output.textContent = saved ? "Key saved for this tab." : "Using local terms.";
}
get("useKey").onclick = () => configure(key.value.trim());
clear.onclick = () => configure("");
function localAnswer(question: string, terms: string) {
	if (/\b(book|reserve|booking|reservation|seats?)\b/i.test(question))
		return "The studio cannot book seats. Pair with dinner for a simulation only.";
	const answer: string[] = [];
	if (/\b(parking|park)\b/i.test(question))
		answer.push("Parking details are not published.");
	if (/\b(deadline|cutoff|until|notice)\b/i.test(question))
		answer.push("A cancellation deadline is not published.");
	if (
		/\b(when|times?|schedule|minutes?|starts?|duration|long|hours?|tonight|availability|available)\b/i.test(
			question,
		)
	)
		answer.push(
			"Simulated schedule. " +
				slots +
				" " +
				lesson +
				" Live times and seat availability are not published.",
		);
	if (/\b(walk|far|distance|metres?|meters?)\b/i.test(question))
		answer.push(studio.distanceMeters + " m from dinner in the simulation.");
	if (
		/\b(materials?|paper|ink|supplies|make|included)\b/i.test(question) &&
		!/\bparking\b/i.test(question)
	)
		answer.push(
			"All print materials are included. Take home a botanical print on cotton paper.",
		);
	if (
		/\b(cost|price|much|terms|cancel\w*|refund\w*|free|fee)\b/i.test(question)
	)
		answer.push(terms);
	return (
		answer.join(" ") ||
		"That detail is not published. Ask about price, cancellation or materials."
	);
}
send.onclick = async () => {
	const question = get("question").value.trim();
	if (!question) {
		output.textContent = "Enter a workshop question.";
		return;
	}
	const current = saved;
	send.disabled = true;
	output.textContent = "Reading the studio quote…";
	try {
		const site = validateManifest(await local("agent-manifest.json"));
		const ref = site.networks[0];
		if (!ref || !exact(site.llm_router, router)) throw Error();
		const graph = validateNetwork(ref, await local(ref.hocon), true);
		const quote = await merchantQuote(local, studio.id);
		if (!exact(quote, studio)) throw Error();
		const terms =
			quote.name +
			" · $" +
			(quote.price / 100).toFixed(2) +
			" · Free cancellation. No reservation or charge.";
		if (!current) {
			output.textContent = localAnswer(question, terms);
			return;
		}
		const messages: object[] = [
			{
				role: "system",
				content:
					graph.tools[0]?.instructions +
					" Use read_quote. Reply with the requested field name: price, cancellation or both.",
			},
			{ role: "user", content: question },
		];
		const ids = new Set();
		for (let i = 0; i < graph.max_steps && saved === current; i++) {
			const reply = parse(
				await query(
					{
						key: current,
						provider: "chat",
						base: router.byok_router,
						model: router.model,
						messages: false,
					},
					{
						messages,
						tools: [{ type: "function", function: tool }],
						max_tokens: 180,
					},
				),
				false,
			);
			if (saved !== current) return;
			const call = reply.call;
			if (!call && typeof reply.text === "string" && reply.text.trim()) {
				// The assistant can choose a field, but the listing supplies every value.
				const focus = ids.size ? reply.text.trim().toLowerCase() : "";
				output.textContent =
					focus === "price"
						? "Studio session · $" + (quote.price / 100).toFixed(2) + " USD."
						: focus === "cancellation"
							? "Free cancellation."
							: terms;
				return;
			}
			if (
				!call ||
				call.name !== tool.name ||
				!exact(call.args, {}) ||
				typeof call.id !== "string" ||
				!call.id ||
				ids.has(call.id)
			)
				break;
			ids.add(call.id);
			messages.push(reply.assistant, {
				role: "tool",
				tool_call_id: call.id,
				content: JSON.stringify(quote),
			});
		}
		throw Error();
	} catch (reason) {
		if (current === saved)
			output.textContent =
				"Quote unavailable. " +
				(current ? modelProblem(reason) : "Check the published terms.");
	} finally {
		send.disabled = false;
	}
};
