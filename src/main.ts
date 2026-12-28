import { available, closed, nextEvening } from "./hours.ts";
import { showOffers } from "./offers.ts";
import { conflictTable, receiptTable } from "./evidence.ts";
import { comparison, commissionPercent, platformFee } from "./core/ledger.ts";
import { merchantBuilder } from "./merchant.ts";
import { money, renderBill } from "./receipts.ts";
import {
	compareWorkshops,
	run,
	type Telemetry,
	authorize,
	type Authorization,
	previewBill,
	Declined,
} from "./runtime.ts";
import { interpret, type Intent } from "./intent.ts";
import { concierge } from "./concierge.ts";
import { configure } from "./model.ts";

import { remember, readDraft } from "./return.ts";
import { nightOut } from "./core/mandate.ts";
import { studio } from "./peer.ts";
import { exact, type Listing } from "./discovery.ts";
import { QuoteConflict } from "./refresh.ts";
let peer: Listing | undefined;
let peerAddress: string | undefined;
const localTime = (unix: number) =>
	new Date(unix * 1000).toLocaleString("en-US", {
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
		timeZoneName: "short",
	});
const el = (id: string) => document.getElementById(id) as HTMLElement;
function required<T>(value: T | null | undefined): T {
	if (value == null) throw Error("Missing interface element");
	return value;
}
const trigger = el("run") as HTMLButtonElement;
const status = el("startup");
const detail = el("detail") as HTMLDialogElement;
const { setSummary, client } = configure();
const send = el("send") as HTMLButtonElement;
const example = el("tryExample") as HTMLButtonElement;
const requestInput = el("request") as HTMLInputElement;
const reply = el("reply");
const compare = el("compare") as HTMLButtonElement;
const expand = el("expand") as HTMLButtonElement;
const offers = el("offers");
const review = el("offerReview") as HTMLDetailsElement;
let compared = false;
const clearDraft = el("resetDraft") as HTMLButtonElement;

const reasons: Record<string, string> = {
	SURGE: "hidden fee",
	ITEMS: "item category",
	CANCELLATION: "cancellation policy",
	BUDGET: "total budget",
	DISTANCE: "walking distance",
};
const rows = [
	["identity", "KYA", "KYA trust score"],
	["mandate", "Mandate", "Signed mandate"],
	["frames", "x402 frames", "HTTP 402 handshake"],
	["conflict", "Intent Diff", "Conflict Report"],
	["receipt", "Receipt", "Receipt verification"],
] as const;
for (const [id, label, title] of rows) {
	const b = document.createElement("button");
	b.id = id;
	b.title = title;
	b.textContent = label;
	b.append(document.createElement("b"));
	el("inspector").append(b);
}
el("stamp").onclick = () => el("conflict").click();
el("seal").onclick = () => el("receipt").click();
for (const b of document.querySelectorAll<HTMLButtonElement>(".close"))
	b.onclick = () => b.closest("dialog")?.close();
const payload = el("payload");
const technical = el("technical");
function toggleDetails(open: boolean) {
	payload.hidden = !open;
	technical.setAttribute("aria-expanded", String(open));
}
technical.onclick = () => toggleDetails(payload.hidden === true);
function report(
	id: string,
	badge: string,
	summary: string,
	data?: unknown,
	...evidence: HTMLTableElement[]
) {
	const button = el(id) as HTMLButtonElement;
	button.disabled = !data;
	const label = required(button.querySelector("b"));
	label.textContent = badge;
	button.onclick = () => {
		el("detailTitle").textContent = button.title;
		el("detailSummary").textContent = summary;
		el("plain").replaceChildren(...evidence);
		toggleDetails(!evidence.length);
		payload.textContent = JSON.stringify(data, null, 2);
		detail.showModal();
		payload.scrollTop = 0;
		detail.scrollTop = 0;
	};
}
const benefit = required(document.querySelector<HTMLElement>(".benefit"));
const progress = el("progress");
const controls = ["cap", "cancel", "distance"].map(
	(id) => el(id) as HTMLSelectElement,
);
const values = () => ({
	cap: Number((el("cap") as HTMLSelectElement).value),
	cancellation: (el("cancel") as HTMLSelectElement).value,
	maxDistanceMeters: Number((el("distance") as HTMLSelectElement).value),
});
let initial: ReturnType<typeof values> | undefined;
const buttonLabel = required(trigger.querySelector("span"));
function showAction(label: string, pending = false) {
	buttonLabel.textContent = label;
	trigger.ariaBusy = String(pending);
}
const incoming =
	new URLSearchParams(location.search).get("merchant") === studio.id;
const restored = incoming ? readDraft() : undefined;
const returnNotice = el("returnLimits");
if (incoming) {
	returnNotice.hidden = false;
	returnNotice.textContent = restored
		? "Review your saved limits · " + describe(restored.draft)
		: (restored === null
				? "Could not restore your limits. "
				: "No saved limits. ") +
			"Connecting starts a new plan under $60, within 500 m, with free cancellation.";
}
let signed: Authorization | undefined;
let revision = 0;
let ready = false;
function studioSelected() {
	return !!peer && exact(peer, studio);
}
function category() {
	if (studioSelected()) return "workshop";
	return peer?.category === "parking"
		? "parking"
		: peer?.category === "service"
			? "service"
			: "workshop";
}
function basket(single: boolean) {
	const dinner =
		peer?.category === "restaurant" ? "Dinner at " + peer.name : "Dinner";
	if (single) return dinner + " only";
	if (peer?.category === "parking")
		return dinner + " and parking at " + peer.name;
	if (peer?.category === "service" && !studioSelected())
		return dinner + " and a local service from " + peer.name;
	return (
		dinner +
		" and a botanical print workshop" +
		(studioSelected() || namedStudio() ? " at " + studio.name : "")
	);
}
function reset(draft?: Intent) {
	const single = draft?.single ?? false;
	const pending = !!requestInput.value && !draft;
	const defaultTime = nextEvening(
		nightOut(Math.floor(Date.now() / 1000)).starts,
	);
	compare.hidden =
		!document.getElementById("studioLink") || !!peer || single || pending;
	compared = false;
	expand.hidden = offers.hidden = review.hidden = true;
	review.open = false;
	offers.replaceChildren();
	const cap = money(values().cap).replace(/\.00$/, "");
	el("activity").textContent = pending
		? "Clarify your request to see the plan."
		: basket(single);
	el("budget").textContent = pending ? "" : "under " + cap + ".";
	el("when").textContent = draft
		? localTime(draft.starts)
		: pending
			? "Time pending"
			: new Date(defaultTime * 1000).toDateString() ===
					new Date().toDateString()
				? "Tonight"
				: "Tomorrow";
	requestInput.placeholder =
		"Dinner and " +
		(category() === "parking" ? "parking" : "a " + category()) +
		" under " +
		cap;
	el("intent").textContent = "";
	reply.textContent = "";
	for (const [id] of rows) report(id, "—", "");
	el("stamp").hidden = el("seal").hidden = el("record").hidden = true;
	el("route").textContent =
		el("rejected").textContent =
		el("breakdown").textContent =
			"";
	el("demo").dataset.step = "ready";
	el("problem").hidden = true;
	el("experiments").hidden = benefit.hidden = progress.hidden = true;
	(el("assumptions") as HTMLDetailsElement).open = false;
	el("live").className = "";
	el("live").textContent = "Standby";
	el("phase").textContent = "Preview · USD";
	setSummary("");
	renderBill(
		studioSelected() ? undefined : peer?.category,
		undefined,
		false,
		single,
	);
}
function mandateReport(m: Authorization["mandate"]) {
	const plan = m.claims.constraints[0];
	el("when").textContent = localTime(plan.starts);
	report(
		"identity",
		m.claims.kya.score + " · Sample",
		"Sample score, not a credit rating. The browser verified the local mandate signature and its temporary public key binding. No external identity was checked.",
		{ ...m.claims.kya, ...m.claims.cnf },
	);
	report(
		"mandate",
		"Signed",
		localTime(plan.starts) +
			" to " +
			localTime(plan.ends) +
			". Free cancellation " +
			(plan.cancellation === "free" ? "required" : "optional") +
			", up to " +
			plan.maxDistanceMeters +
			" m and strictly under " +
			money(plan.cap) +
			". Amounts use USD cents.",
		m,
	);
}
async function update(sign: boolean) {
	initial = undefined;
	if (incoming) sign = false;
	const version = ++revision;
	reset();
	signed = undefined;
	compare.disabled =
		example.disabled =
		requestInput.disabled =
		send.disabled =
		trigger.disabled =
			true;
	if (!ready) {
		el("problem").hidden = false;
		return;
	}
	showAction(sign ? "Signing…" : "Loading…", true);
	const options = values();
	status.textContent = sign ? "Signing mandate…" : "No active mandate";
	try {
		const [bill, draft] = await Promise.all([
			peer ? previewBill(options, peer) : undefined,
			sign ? authorize(options, peer) : undefined,
		]);
		if (version !== revision) return;
		if (bill)
			renderBill(studioSelected() ? undefined : peer?.category, bill, true);
		if (draft) {
			signed = draft;
			mandateReport(draft.mandate);
			status.textContent = "Mandate signed";
		}
	} catch {
		if (version === revision) status.textContent = "No active mandate";
	} finally {
		if (version === revision) {
			showAction("Run demo");
			compare.disabled =
				example.disabled =
				requestInput.disabled =
				send.disabled =
				trigger.disabled =
					false;
		}
	}
}
if (incoming) el("demoTab").addEventListener("click", () => remember());
merchantBuilder((next, address) => {
	if (incoming) remember();
	peerAddress = address;
	peer = next;
	el("selected").hidden = !peer;
	el("selection").textContent = peer
		? "Selected merchant · " + peer.name + " · " + money(peer.price)
		: "";
	if (requestInput.value) requestInput.dispatchEvent(new Event("input"));
	else void update(!peerAddress);
}, incoming && !restored);
for (const control of controls)
	control.onchange = () => void update(!peerAddress);
reset();
try {
	const response = await fetch("./status.json", {
		credentials: "omit",
		redirect: "error",
	});
	if (!response.ok || (await response.json()).name !== "ZeroCut") throw Error();
	ready = true;
	await update(false);
	for (const control of controls) control.disabled = false;
} catch {
	showAction("Unavailable");
	status.textContent = "No active mandate";
	el("problem").hidden = false;
	el("problem").textContent = "Site data unavailable. Reload to try again.";
}
function busy(value: boolean) {
	for (const input of [
		trigger,
		compare,
		expand,
		clearDraft,
		example,
		send,
		requestInput,
		el("settings") as HTMLButtonElement,
		...controls,
		el("builderTab") as HTMLButtonElement,
		el("removePeer") as HTMLButtonElement,
	])
		input.disabled = value;
	if (!value && requestInput.value)
		for (const control of controls) control.disabled = true;
}
let submitted: ReturnType<typeof values> | undefined;
let reviewedAt = 0;
function requestsStudio() {
	return /\boak\s+(?:&|and)\s+pine\b/i.test(requestInput.value);
}
function namedStudio() {
	return !peer && requestsStudio();
}
function parse(at: number, useModel = !!client()) {
	return interpret(
		requestInput.value,
		submitted ?? initial ?? values(),
		studioSelected() || namedStudio() ? "studio" : category(),
		useModel,
		at,
	);
}
function describe(d: Intent) {
	return [
		d.single
			? "Dinner only"
			: "Dinner + " +
				(category() === "workshop" ? "print workshop" : category()),
		localTime(d.starts) + " for 3 hours",
		"Under " + money(d.cap),
		"Up to " + d.maxDistanceMeters + " m",
		"Free cancellation " +
			(d.cancellation === "free" ? "required" : "optional"),
	].join(" · ");
}
example.onclick = () => {
	requestInput.value =
		"Dinner and " +
		(category() === "parking" ? "parking" : "a " + category()) +
		" tomorrow at 7 pm under $55, free cancellation, within 400 m";
	requestInput.dispatchEvent(new Event("input"));
	requestInput.focus();
	requestInput.setSelectionRange(0, 0);
	requestInput.scrollLeft = 0;
};
clearDraft.onclick = () => {
	requestInput.value = "";
	requestInput.dispatchEvent(new Event("input"));
	requestInput.focus();
};
let preview: Intent | string = "";
requestInput.oninput = () => {
	if (!ready) return;
	signed = undefined;
	initial ??= values();
	reviewedAt = Math.floor(Date.now() / 1000);
	preview = parse(reviewedAt);
	const typed = !!requestInput.value;
	clearDraft.hidden = !typed;

	showAction(typed ? "Review locally" : "Run demo");
	for (const control of controls) control.disabled = typed;
	showLimits(typeof preview === "string" ? initial : preview);
	reset(typeof preview === "string" ? undefined : preview);
	if (!typed) initial = submitted = undefined;
	status.textContent = "No active mandate";
	el("intent").textContent =
		typeof preview === "string"
			? ""
			: "Review before signing · " +
				describe(preview) +
				(available(preview.starts) ? "" : " · " + closed);
};
function setLimit(id: string, n: number, label: string) {
	const select = el(id) as HTMLSelectElement;
	select.querySelector("[data-custom]")?.remove();
	if (![...select.options].some((option) => option.value === String(n))) {
		const option = new Option(label, String(n));
		option.dataset.custom = "true";
		select.add(option);
	}
	select.value = String(n);
}
function showLimits(draft: ReturnType<typeof values>) {
	setLimit("cap", draft.cap, money(draft.cap));
	setLimit("distance", draft.maxDistanceMeters, draft.maxDistanceMeters + " m");
	(el("cancel") as HTMLSelectElement).value = draft.cancellation;
}
if (ready && restored) {
	showLimits(restored.draft);
	requestInput.value = restored.text;
	requestInput.dispatchEvent(new Event("input"));
}
function acceptChanges(next: Intent) {
	const prior = restored?.draft;
	if (
		restored === null ||
		(prior &&
			((restored?.named && !requestsStudio() && !studioSelected()) ||
				next.cap > prior.cap ||
				next.maxDistanceMeters > prior.maxDistanceMeters ||
				(prior.cancellation === "free" && next.cancellation !== "free") ||
				prior.single !== next.single ||
				prior.starts !== next.starts))
	) {
		if (!confirm("Review changed limits. " + describe(next) + ". Continue?"))
			return false;
	}
	return true;
}
const visit = document.getElementById("studioLink");
if (visit)
	visit.onclick = (event) => {
		const limits = values();
		const at = Math.floor(Date.now() / 1000);
		const starts = signed?.plan.starts ?? nextEvening(nightOut(at).starts);
		const plan = requestInput.value
			? typeof preview === "string"
				? undefined
				: preview
			: restored ||
					limits.cap !== 6000 ||
					limits.maxDistanceMeters !== 500 ||
					limits.cancellation !== "free"
				? { ...limits, starts, single: false }
				: undefined;
		if (plan && !acceptChanges(plan)) {
			event.preventDefault();
			return;
		}
		if (
			!ready ||
			trigger.disabled ||
			(requestInput.value && !plan) ||
			(peer && !studioSelected()) ||
			!remember(plan, requestsStudio())
		) {
			event.preventDefault();
			reply.textContent =
				"Finish or clear the current request and remove any other merchant before visiting the studio. This tab must allow temporary draft storage.";
		}
	};
compare.onclick = expand.onclick = () => {
	if (trigger.disabled || compare.hidden) return;
	if (requestInput.value) submit(false, false, true);
	else void checkout(undefined, undefined, false, false, true);
};
trigger.onclick = () => {
	if (compared) compare.click();
	else if (requestInput.value || initial) submit(false);
	else void checkout();
};
el("ask").onsubmit = (e) => {
	e.preventDefault();
	submit(!!client());
};
el("testChange").onclick = () => {
	if (compared) {
		if (requestInput.value) submit(false, true, true);
		else void checkout(undefined, undefined, false, true, true);
	} else if (requestInput.value || initial) submit(false, true);
	else void checkout(undefined, undefined, false, true);
};
function submit(useModel: boolean, testPrice = false, search = false) {
	if (send.disabled) return;
	// Keep the proposed start while it is still actionable. Reinterpret relative days at midnight.
	const now = Math.floor(Date.now() / 1000);
	const current =
		typeof preview !== "string" &&
		now >= reviewedAt &&
		preview.starts > now + 10 &&
		new Date(now * 1000).toDateString() ===
			new Date(reviewedAt * 1000).toDateString();
	const draft = parse(current ? reviewedAt : now, useModel);
	if (typeof draft === "string") {
		requestInput.dispatchEvent(new Event("input"));
		reply.textContent = draft;
		return;
	}
	if (!available(draft.starts)) {
		reply.textContent = closed;
		return;
	}
	if (namedStudio() && !search) {
		reply.textContent = el("studioLink")
			? "Choose Compare with Oak & Pine to check its published offer. No other workshop will be substituted."
			: "Choose Oak & Pine in Merchant Builder and connect to check this offer.";
		return;
	}
	if (typeof preview === "string" || !exact(preview, draft)) {
		requestInput.dispatchEvent(new Event("input"));
		el("intent").textContent = "Review before signing · " + describe(draft);
		reply.textContent =
			"The request changed. Review the updated details and send again.";
		return;
	}
	showLimits(draft);
	submitted = values();
	signed = undefined;
	void checkout(requestInput.value.trim(), draft, useModel, testPrice, search);
}
async function checkout(
	text?: string,
	draft?: Intent,
	useModel = false,
	testPrice = false,
	search = false,
) {
	if (trigger.disabled) return;
	const next = draft ?? {
		...values(),
		starts: nextEvening(nightOut(Math.floor(Date.now() / 1000)).starts),
		single: false,
	};
	if (!acceptChanges(next)) return;
	busy(true);
	const prepared =
		signed && signed.mandate.claims.exp > Date.now() / 1000 + 10
			? signed
			: undefined;
	signed = undefined;
	reset(draft);
	if (draft) el("intent").textContent = describe(draft);
	el("phase").textContent = "Comparing · USD";
	el("live").textContent = "Running";
	showAction("Running…", true);
	const demo = el("demo");
	progress.hidden = false;
	progress.textContent = "Checking the signed spending limit…";
	const refusals: {
		merchant: string;
		total: number;
		violations: Extract<
			Telemetry,
			{ kind: "blocked" }
		>["conflict"]["violations"];
	}[] = [];
	let merchant = "";
	let quoted: Extract<Telemetry, { kind: "quote" }> | undefined;
	const quotes: unknown[] = [];
	const event = async (e: Telemetry) => {
		demo.dataset.step = e.kind;
		switch (e.kind) {
			case "discovery":
				status.textContent = "Merchants found";
				break;
			case "mandate":
				status.textContent = "Mandate signed";
				mandateReport(e.mandate);
				break;
			case "quote":
				merchant = e.node.name;
				quoted = e;
				progress.textContent = "Checking " + merchant + " against the mandate…";
				status.textContent = merchant + " · " + money(e.quote.total);
				quotes.push(e.body);
				report(
					"frames",
					"HTTP 402",
					"Signed offer. No simulated funds have moved.",
					quotes,
				);
				break;
			case "blocked": {
				const issues = e.conflict.violations
					.map((v) => reasons[v.rule] ?? v.rule)
					.join(", ");
				progress.textContent = merchant + " blocked · " + issues;
				status.textContent = "Offer blocked";
				el("stamp").hidden = el("record").hidden = false;
				refusals.push({
					merchant,
					total: required(quoted).quote.total,
					violations: e.conflict.violations,
				});
				el("stampReason").textContent = refusals.some((r) =>
					r.violations.some((v) => v.rule === "SURGE"),
				)
					? "SURGE / POLICY"
					: "POLICY";
				if (quoted && !el("rejected").textContent) {
					const { quote } = quoted;
					el("rejected").textContent =
						merchant +
						" · " +
						(quote.cancellation === "none"
							? "Non-refundable"
							: "Free cancellation") +
						" · " +
						money(quote.total);
					el("breakdown").textContent =
						"Dinner " +
						money(quote.dinner) +
						(quote.parking !== undefined
							? " + parking " + money(quote.parking)
							: quote.service === undefined
								? ""
								: " + " + category() + " " + money(quote.service)) +
						" + fee " +
						money(quote.fee);
				}
				el("route").textContent =
					refusals.length > 1
						? "Also blocked · " +
							merchant +
							" · " +
							money(required(quoted).quote.total)
						: merchant + " rejected · " + issues;

				report(
					"conflict",
					"Blocked",
					merchant + " was blocked before payment. Check " + issues + ".",
					{ ...e.conflict, offers: refusals },
					...refusals.map((r) => {
						const table = conflictTable(r.violations);
						table.createCaption().textContent =
							r.merchant + " · " + money(r.total);
						return table;
					}),
				);
				break;
			}
			case "reroute":
				status.textContent = "Finding an alternative…";
				progress.textContent = "Rerouting to " + e.node.name;
				break;
			case "settled": {
				const { bill, outcome } = e;
				if (!refusals.length)
					report(
						"conflict",
						"Clear",
						"The offer met every signed constraint.",
						{ decision: "ACCEPT", violations: [] },
					);
				const [query, booking] = outcome.receipts;
				if (
					!query ||
					!booking ||
					bill.direct.total !== outcome.total ||
					query.claims.cents + booking.claims.cents !== outcome.total
				)
					throw Error("Inconsistent settlement");
				el("experiments").hidden = false;
				const rate = el("rate") as HTMLSelectElement;
				const fee = el("buyerFee") as HTMLSelectElement;
				const volume = el("volume") as HTMLInputElement;
				function updateComparison() {
					const priced = {
						...bill,
						...comparison(
							bill.dinner,
							bill.second,
							Number(fee.value),
							Number(rate.value),
						),
					};
					renderBill(
						studioSelected() ? undefined : peer?.category,
						priced,
						false,
						draft?.single,
					);
					const saved = money(priced.legacy.total - priced.direct.total);
					const kept = money(priced.direct.net - priced.legacy.net);
					const count = Number(volume.value);
					el("monthly").textContent =
						/^\d{1,6}$/.test(volume.value) && count <= 100000
							? money(priced.subtotal) +
								" × " +
								priced.legacy.rate +
								((priced.subtotal * priced.legacy.rate) % 100
									? "% ≈ "
									: "% = ") +
								kept +
								" per order. " +
								count +
								(count === 1 ? " order × " : " orders × ") +
								kept +
								" = " +
								((priced.legacy.commission * count) / 100).toLocaleString(
									"en-US",
									{ style: "currency", currency: "USD" },
								) +
								" per month."
							: "Enter a whole number of orders from 0 to 100,000.";
					const totals = benefit.querySelectorAll("b");
					required(totals[0]).textContent = saved;
					required(totals[1]).textContent = kept;
					setSummary(
						"The same basket costs " +
							money(priced.legacy.total) +
							" with a " +
							money(priced.legacy.fee) +
							" platform fee and " +
							money(priced.direct.total) +
							" direct. The customer saves " +
							saved +
							". Merchants keep " +
							kept +
							" more by avoiding " +
							priced.legacy.rate +
							"% commission.",
					);
				}
				volume.oninput = rate.onchange = fee.onchange = updateComparison;
				el("defaultFees").onclick = () => {
					volume.value = volume.defaultValue;
					rate.value = String(commissionPercent);
					fee.value = String(platformFee);
					updateComparison();
				};
				el("defaultFees").click();
				benefit.hidden = false;
				progress.hidden = true;
				const credit = money(query.claims.cents);
				el("record").hidden = el("seal").hidden = false;
				el("reference").textContent = booking.claims.transaction.slice(0, 8);
				el("route").textContent =
					(refusals.length ? "Rerouted to " : "Booked with ") +
					merchant +
					" · " +
					bill.distance +
					" m";
				report(
					"frames",
					"Settled",
					"The " +
						credit +
						" query counts toward the booking. Each leg has three headers.",
					{ challenges: quotes, frames: outcome.frames },
				);
				report(
					"receipt",
					"Verified",
					"Both signatures verified for " +
						bill.restaurant +
						(bill.merchant ? " and " + bill.merchant : "") +
						". The quote counts toward the total. No real charges.",
					{
						total: outcome.total,
						receipts: outcome.receipts,
						publicKey: e.key,
					},
					receiptTable(query.claims.cents, booking.claims.cents, outcome.total),
				);
				el("phase").textContent = "Settled · USD";
				el("live").textContent = "Complete";
				status.textContent = "Receipt verified";
				if (
					!document.querySelector("dialog[open]") &&
					el("record").getBoundingClientRect().bottom > innerHeight
				)
					el("comparison").scrollIntoView({
						block: "end",
						behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
							? "instant"
							: "smooth",
					});
				return;
			}
		}
		if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
			await new Promise((r) => setTimeout(r, e.kind === "blocked" ? 900 : 330));
	};
	try {
		let snapshot: Authorization["snapshot"];
		let selection = peer;
		let address = peerAddress;
		if (search) {
			if (peer || next.single || compare.hidden) throw new Declined();
			progress.textContent = "Checking approved workshop offers…";
			const result = await compareWorkshops(next, namedStudio());
			showOffers(offers, result);
			if (!result.best) throw new Declined();
			snapshot = result.catalog;
			selection = result.best;
			address = result.address;
			review.hidden = false;
			review.open = true;
			required(review.querySelector("div")).replaceChildren(
				...Array.from(offers.children)
					.slice(1)
					.map((row) => row.cloneNode(true)),
			);
		}
		const auth =
			(!search && prepared) ||
			(await authorize(
				values(),
				selection,
				search ? next : draft,
				address,
				snapshot,
			));
		if (!text && !testPrice && !search) await run(event, peer, auth);
		else {
			reply.textContent = await concierge(
				text ?? "Review the current basket",
				useModel ? client() : undefined,
				auth,
				selection,
				event,
				testPrice,
			);
			if (el("seal").hidden) {
				if (search) {
					expand.textContent = "Recheck approved offers";
					expand.hidden = false;
				}
				progress.hidden = true;
				el("live").textContent = "No booking";
				el("phase").textContent = "Unconfirmed";
				status.textContent = "No booking confirmed";
			}
		}
	} catch (error) {
		const declined =
			error instanceof Declined || error instanceof QuoteConflict;
		if (text) reply.textContent = "Local simulation · No booking confirmed.";
		demo.dataset.step = declined ? "declined" : "error";
		progress.hidden = true;
		el("problem").hidden = false;
		el("problem").textContent = declined
			? "No offer meets these limits. $0.00 charged. Adjust the mandate and try again."
			: "Unable to verify this run. Check merchant data and try again.";
		status.textContent = "No booking confirmed";
		el("phase").textContent = "Unconfirmed";
		el("live").textContent = "Stopped";
		if (!compare.hidden && (declined || search)) {
			expand.hidden = false;
			expand.textContent = search
				? "Recheck approved offers"
				: "Compare with Oak & Pine";
			if (search && !declined)
				el("problem").textContent =
					"Could not verify the published quote. $0.00 charged.";
			if (search && error instanceof QuoteConflict) {
				offers.hidden = review.hidden = true;
			}
		}
		if (error instanceof QuoteConflict) {
			const summary =
				"Quote changed or unavailable. $0.00 charged. Review the offer again.";
			el("problem").textContent = summary;
			el("stamp").hidden = el("record").hidden = false;
			el("stampReason").textContent = "QUOTE";
			el("rejected").textContent =
				error.issues[0]?.rule === "CATALOG"
					? "Compared offers"
					: (peer?.name ?? (merchant || studio.name));
			el("route").textContent = "Stopped before payment";
			el("breakdown").textContent = error.issues
				.map((v) => v.rule.replaceAll("_", " ").toLowerCase())
				.join(" · ");
			report(
				"conflict",
				"Blocked",
				summary,
				{ decision: "DECLINE", violations: error.issues, offers: refusals },
				conflictTable(error.issues),
			);
		}
	} finally {
		compared = search;
		showAction(
			search ? "Compare again" : text ? "Review locally" : "Run again",
		);
		busy(false);
	}
}
