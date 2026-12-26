import { merchantBuilder } from "./merchant.ts";
import { run, type Telemetry } from "./runtime.ts";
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
const money = (cents: number) => "$" + (cents / 100).toFixed(2);
const reasons: Record<string, string> = {
	SURGE: "event fee",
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
function comparison(
	id: string,
	dinner: number,
	parking: number,
	surge: number,
) {
	const legacy = id === "legacy";
	const gross = dinner + parking;
	const commission = legacy ? Math.round(gross * 0.28) : 0;
	const card = el(id);
	required(card.querySelector("strong")).textContent = money(gross + surge);
	const values = [
		money(dinner),
		money(parking),
		(surge ? "+" : "") + money(surge),
		legacy ? "28%" : "0%",
		money(gross - commission),
	];
	card.querySelectorAll("dd").forEach((dd, index) => {
		dd.textContent = values[index] ?? "";
	});
	return { total: gross + surge, net: gross - commission };
}
function reset() {
	for (const [id] of rows) report(id, "—", "");
	required(el("receipt").querySelector("span span")).textContent =
		"KarPak settlement";
	el("problem").hidden = true;
	el("live").className = "";
	setSummary("");
}
reset();
merchantBuilder((next) => {
	peer = next;
	reset();
	el("selected").hidden = !peer;
	el("selection").textContent = peer
		? "Selected merchant · " + peer.name + " · " + money(peer.price)
		: "";
	el("phase").textContent = "Preview · USD";
	el("live").textContent = "Standby";
	status.textContent = "No active mandate";
	const benefit = required(document.querySelector<HTMLElement>(".benefit"));
	benefit.hidden = true;
});
try {
	const response = await fetch("./status.json", {
		credentials: "omit",
		redirect: "error",
	});
	if (!response.ok || (await response.json()).name !== "ZeroCut") throw Error();
	status.textContent = "No active mandate";
	trigger.disabled = false;
} catch {
	status.setAttribute("role", "alert");
	status.textContent = "Site data unavailable. Reload to try again.";
}
const buttonLabel = required(trigger.querySelector("span"));
trigger.onclick = async () => {
	if (trigger.disabled) return;
	trigger.disabled = true;
	(el("builderTab") as HTMLButtonElement).disabled = true;
	(el("removePeer") as HTMLButtonElement).disabled = true;
	reset();
	el("phase").textContent = "Comparing · USD";
	el("live").textContent = "Running";
	el("live").className = "green";
	buttonLabel.textContent = "Running…";
	const preview = el("demo");
	preview.dataset.step = "discovery";
	let legacy = { total: 0, net: 0 };
	let direct = { total: 0, net: 0 };
	let rejected = false;
	const benefit = required(document.querySelector<HTMLElement>(".benefit"));
	benefit.hidden = true;
	const progress = el("progress");
	progress.hidden = false;
	progress.textContent = "Checking the signed spending limit…";
	let lot = "";
	const quotes: unknown[] = [];
	const event = async (e: Telemetry) => {
		preview.dataset.step = e.kind;
		switch (e.kind) {
			case "discovery":
				status.textContent = "3 merchant nodes found";
				break;
			case "mandate": {
				const plan = e.mandate.claims.constraints[0];
				status.textContent = "Mandate signed";
				report(
					"identity",
					e.mandate.claims.kya.score + " / 100",
					"Simulated local identity score. The mandate binds DoWhat to a temporary public key.",
					{ ...e.mandate.claims.kya, ...e.mandate.claims.cnf },
				);
				report(
					"mandate",
					"Signed",
					localTime(plan.starts) +
						" to " +
						localTime(plan.ends) +
						". Free cancellation and a total strictly under $60. Amounts use USD cents and times use Unix seconds.",
					e.mandate,
				);
				break;
			}
			case "quote": {
				const q = e.quote;
				lot = e.node.name;
				progress.textContent = "Checking " + lot + " against the mandate…";
				el("direct").classList.toggle("warning", q.fee > 0);
				status.textContent = e.node.name + " · " + money(q.total);
				if (!quotes.length)
					legacy = comparison("legacy", q.dinner, q.parking, 2000);
				direct = comparison("direct", q.dinner, q.parking, q.fee);
				quotes.push(e.body);
				report(
					"frames",
					"HTTP 402",
					"Signed quote request. No simulated funds have moved.",
					quotes,
				);
				break;
			}
			case "blocked":
				rejected = true;
				progress.textContent =
					lot + " blocked before payment · Review the Conflict Report";
				status.textContent = "Offer blocked · $0 charged";
				report(
					"conflict",
					"Blocked",
					lot +
						" was blocked before payment. Check " +
						e.conflict.violations
							.map((v) => reasons[v.rule] ?? v.rule)
							.join(", ") +
						".",
					e.conflict,
					"bad",
				);
				break;
			case "reroute":
				status.textContent = "Finding an alternative…";
				progress.textContent = "Rerouting to " + e.node.name;
				break;
			case "settled": {
				benefit.hidden = false;
				progress.hidden = true;
				required(el("receipt").querySelector("span span")).textContent =
					lot + " · $0.01 credited";
				const saved = money(legacy.total - e.outcome.total);
				const kept = money(direct.net - legacy.net);
				const totals = el("demo").querySelectorAll(".benefit b");
				required(totals[0]).textContent = saved;
				required(totals[1]).textContent = kept + " more";
				report(
					"frames",
					"Settled",
					"The $0.01 query is credited toward the booking. Each leg has three headers.",
					{ challenges: quotes, frames: e.outcome.frames },
				);
				report(
					"receipt",
					"Verified",
					"Both ES256 signatures verified against the session key. This simulation makes no real charges.",
					{ receipts: e.outcome.receipts, publicKey: e.key },
				);
				if (!rejected)
					report("conflict", "Clear", "No conflicts found.", {
						violations: [],
					});
				el("phase").textContent = "Final · USD";
				el("live").textContent = "Complete";
				status.textContent = "Receipt verified";
				setSummary(
					"Legacy total " +
						money(legacy.total) +
						" includes a $20 event fee. Direct total " +
						money(e.outcome.total) +
						". Merchant commission falls from 28% to zero. Consumer savings " +
						saved +
						". Merchants keep " +
						kept +
						" more.",
				);
				return;
			}
		}
		if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
			await new Promise((r) => setTimeout(r, e.kind === "blocked" ? 950 : 430));
	};
	try {
		await run(event, peer);
	} catch {
		progress.hidden = true;
		el("problem").hidden = false;
		el("problem").textContent =
			"Unable to verify this run. Check the merchant data and try again.";
		status.textContent = "No booking confirmed";
		el("phase").textContent = "Unconfirmed";
		el("live").textContent = "Stopped";
		el("live").className = "red";
	} finally {
		buttonLabel.textContent = "Run again";
		(el("builderTab") as HTMLButtonElement).disabled = false;
		(el("removePeer") as HTMLButtonElement).disabled = false;
		trigger.disabled = false;
	}
};
