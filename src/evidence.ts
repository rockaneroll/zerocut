import type { Violation } from "./core/mandate.ts";
import { money } from "./receipts.ts";

type Row = [string, string, string];
function table(headings: Row, rows: Row[]) {
	const result = document.createElement("table");
	const head = result.createTHead().insertRow();
	for (const text of headings) {
		const label = document.createElement("th");
		label.scope = "col";
		label.textContent = text;
		head.append(label);
	}
	const body = result.createTBody();
	for (const cells of rows) {
		const row = body.insertRow();
		for (const text of cells) row.insertCell().textContent = text;
	}
	return result;
}
export function conflictTable(issues: Violation[]) {
	return table(
		["Rule", "Expected", "Observed"],
		issues.map(({ rule, expected, observed }): Row => {
			switch (rule) {
				case "CANCELLATION":
					return [
						"Cancellation",
						expected === "free" ? "Free" : "Non-refundable",
						observed === "none" ? "Non-refundable" : "Free",
					];
				case "WALK":
					return ["Walk", expected + " m", observed + " m"];
				case "MERCHANT":
					return ["Merchant", String(expected), String(observed)];
				case "ITEM_PRICE":
				case "TOTAL":
					return [
						rule === "TOTAL" ? "Total" : "Item price",
						money(Number(expected)),
						money(Number(observed)),
					];
				case "SURGE":
					return [
						"Added fee",
						money(Number(expected)),
						money(Number(observed)),
					];
				case "BUDGET":
					return [
						"Total",
						"Under " + money(Number(String(expected).split(" ").at(-1))),
						money(Number(observed)),
					];
				case "DISTANCE":
					return ["Walk", "Up to " + expected + " m", observed + " m"];
				case "ITEMS":
					return [
						"Basket",
						String(expected).replace(",", " + "),
						String(observed).replace(",", " + "),
					];
				default:
					return [rule, String(expected), String(observed)];
			}
		}),
	);
}
export function receiptTable(query: number, booking: number, total: number) {
	return table(
		["Payment", "Amount", "Result"],
		[
			["Quote", money(query), "Verified"],
			["Booking", money(booking), "Verified"],
			["Total", money(total), "Simulated"],
		],
	);
}
