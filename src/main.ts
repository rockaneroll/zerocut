import { merchantBuilder } from "./merchant.ts";
import { money, renderBill } from "./receipts.ts";
import {
	run,
	type Telemetry,
	authorize,
	type Authorization,
	previewBill,
	Declined,
} from "./runtime.ts";
import { configure } from "./model.ts";

import type { Listing } from "./discovery.ts";
let peer: Listing | undefined;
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
const setSummary = configure();

const reasons: Record<string, string> = {
	SURGE: "hidden fee",
	ITEMS: "item category",
	CANCELLATION: "cancellation policy",
	BUDGET: "total budget",
	DISTANCE: "walking distance",
};
const rows = [
	["identity", "user", "KYA trust score", "DoWhat identity"],
	["mandate", "file", "Signed mandate", "AP2 constraints"],
	["frames", "swap", "HTTP 402 handshake", "x402 v2 · offer-and-receipt"],
	["conflict", "shield", "Intent Diff", "Circuit breaker"],
	["receipt", "ticket", "Receipt verification", "KarPak settlement"],
] as const;
const icon = (id: string) =>
	'<svg aria-hidden="true"><use href="#' + id + '"/></svg>';
for (const [id, glyph, title, subtitle] of rows) {
	const b = document.createElement("button");
	b.id = id;
	b.innerHTML =
		icon(glyph) +
		"<span>" +
		title +
		"<span>" +
		subtitle +
		"</span></span><b></b>" +
		icon("arrow");
	el("inspector").append(b);
}
for (const b of document.querySelectorAll<HTMLButtonElement>(".close"))
	b.onclick = () => b.closest("dialog")?.close();
function report(
	id: string,
	badge: string,
	summary: string,
	data?: unknown,
	tone = "good",
) {
	const button = el(id) as HTMLButtonElement;
	button.disabled = !data;
	const label = required(button.querySelector("b"));
	label.textContent = badge;
	label.className = data ? tone : "";
	button.onclick = () => {
		el("detailTitle").textContent =
			id === "conflict"
				? "Conflict Report"
				: (button.querySelector("span")?.firstChild?.textContent ?? "");
		el("detailSummary").textContent = summary;
		required(detail.querySelector("pre")).textContent = JSON.stringify(
			data,
			null,
			2,
		);
		detail.showModal();
		required(detail.querySelector("pre")).scrollTop = 0;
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
const buttonLabel = required(trigger.querySelector("span"));
let signed: Authorization | undefined;
let revision = 0;
let ready = false;
function reset() {
	for (const [id] of rows) report(id, "—", "");
	required(el("receipt").querySelector("span span")).textContent =
		"KarPak settlement";
	el("problem").hidden = true;
	benefit.hidden = progress.hidden = true;
	el("live").className = "";
	el("live").textContent = "Standby";
	el("phase").textContent = "Preview · USD";
	setSummary("");
	renderBill();
}
function mandateReport(m: Authorization["mandate"]) {
	const plan = m.claims.constraints[0];
	report(
		"identity",
		m.claims.kya.score + " / 100",
		"Simulated local identity bound to a temporary public key.",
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
	const version = ++revision;
	reset();
	signed = undefined;
	trigger.disabled = true;
	if (!ready) return;
	const options = values();
	status.textContent = sign ? "Signing mandate…" : "No active mandate";
	try {
		const [bill, draft] = await Promise.all([
			previewBill(options, peer),
			sign ? authorize(options, peer) : undefined,
		]);
		if (version !== revision) return;
		renderBill(bill);
		if (draft) {
			signed = draft;
			mandateReport(draft.mandate);
			status.textContent = "Mandate signed";
		}
	} catch {
		if (version === revision) status.textContent = "No active mandate";
	} finally {
		if (version === revision) trigger.disabled = false;
	}
}
merchantBuilder((next) => {
	peer = next;
	el("selected").hidden = !peer;
	el("selection").textContent = peer
		? "Selected merchant · " + peer.name + " · " + money(peer.price)
		: "";
	required(el("demo").querySelector("h1")).textContent =
		peer?.category === "parking"
			? "Dinner & nearby parking"
			: peer?.category === "service"
				? "Dinner & a local service"
				: "Dinner & a print workshop";
	void update(true);
});
for (const control of controls) control.onchange = () => void update(true);
reset();
try {
	const response = await fetch("./status.json", {
		credentials: "omit",
		redirect: "error",
	});
	if (!response.ok || (await response.json()).name !== "ZeroCut") throw Error();
	ready = true;
	await update(false);
} catch {
	status.setAttribute("role", "alert");
	status.textContent = "Site data unavailable. Reload to try again.";
}
function busy(value: boolean) {
	for (const input of [
		trigger,
		...controls,
		el("builderTab") as HTMLButtonElement,
		el("removePeer") as HTMLButtonElement,
	])
		input.disabled = value;
}
trigger.onclick = async () => {
	if (trigger.disabled) return;
	busy(true);
	const prepared =
		signed && signed.mandate.claims.exp > Date.now() / 1000 + 10
			? signed
			: undefined;
	signed = undefined;
	reset();
	el("phase").textContent = "Comparing · USD";
	el("live").textContent = "Running";
	buttonLabel.textContent = "Running…";
	const demo = el("demo");
	progress.hidden = false;
	progress.textContent = "Checking the signed spending limit…";
	let merchant = "";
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
				report(
					"conflict",
					"Blocked",
					merchant + " was blocked before payment. Check " + issues + ".",
					e.conflict,
					"bad",
				);
				break;
			}
			case "reroute":
				status.textContent = "Finding an alternative…";
				progress.textContent = "Rerouting to " + e.node.name;
				break;
			case "settled": {
				const { bill, outcome } = e;
				const [query, booking] = outcome.receipts;
				if (
					!query ||
					!booking ||
					bill.direct.total !== outcome.total ||
					query.claims.cents + booking.claims.cents !== outcome.total
				)
					throw Error("Inconsistent settlement");
				renderBill(bill);
				benefit.hidden = false;
				progress.hidden = true;
				const credit = money(query.claims.cents);
				required(el("receipt").querySelector("span span")).textContent =
					merchant + " · " + credit + " credited";
				const saved = money(bill.legacy.total - outcome.total);
				const kept = money(bill.direct.net - bill.legacy.net);
				const totals = benefit.querySelectorAll("b");
				required(totals[0]).textContent = saved;
				required(totals[1]).textContent = kept + " more";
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
					"Both ES256 signatures verified. No real charges.",
					{
						total: outcome.total,
						receipts: outcome.receipts,
						publicKey: e.key,
					},
				);
				el("phase").textContent = "Final · USD";
				el("live").textContent = "Complete";
				status.textContent = "Receipt verified";
				setSummary(
					"The same basket costs " +
						money(bill.legacy.total) +
						" with a " +
						money(bill.legacy.fee) +
						" platform fee and " +
						money(outcome.total) +
						" direct. The customer saves " +
						saved +
						". Merchants keep " +
						kept +
						" more by avoiding " +
						bill.legacy.rate +
						"% commission.",
				);
				return;
			}
		}
		if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
			await new Promise((r) => setTimeout(r, e.kind === "blocked" ? 900 : 330));
	};
	try {
		await run(event, peer, prepared ?? (await authorize(values(), peer)));
	} catch (error) {
		const declined = error instanceof Declined;
		demo.dataset.step = declined ? "declined" : "error";
		progress.hidden = true;
		el("problem").hidden = false;
		el("problem").textContent = declined
			? "No offer meets these limits. $0.00 charged. Adjust the mandate and try again."
			: "Unable to verify this run. Check merchant data and try again.";
		status.textContent = "No booking confirmed";
		el("phase").textContent = "Unconfirmed";
		el("live").textContent = "Stopped";
	} finally {
		buttonLabel.textContent = "Run again";
		busy(false);
	}
};
