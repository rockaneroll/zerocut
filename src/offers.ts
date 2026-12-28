import { money } from "./receipts.ts";
import type { compareWorkshops } from "./runtime.ts";

export function showOffers(
	panel: HTMLElement,
	result: Awaited<ReturnType<typeof compareWorkshops>>,
) {
	const title = document.createElement("strong");
	title.textContent =
		result.rows.length === 1
			? "Requested workshop"
			: "Workshop comparison · lowest eligible total";
	panel.replaceChildren(title);
	for (const { node, terms, issues } of result.rows) {
		const reasons = [];
		if (issues.some((x) => x.rule === "SURGE")) reasons.push("added fee");
		if (issues.some((x) => x.rule === "BUDGET")) reasons.push("budget limit");
		if (issues.some((x) => x.rule === "DISTANCE")) reasons.push("long walk");
		if (issues.some((x) => x.rule === "CANCELLATION"))
			reasons.push("non-refundable");
		const row = document.createElement("p");
		const chosen = result.best === node;
		row.textContent = [
			node.name,
			money(terms.total),
			terms.distanceMeters + " m",
			chosen
				? "Best match"
				: reasons.join(", ") || (issues.length ? "Unavailable" : "Eligible"),
		].join(" · ");
		if (chosen) row.className = "match";
		panel.append(row);
	}
	panel.hidden = false;
}
