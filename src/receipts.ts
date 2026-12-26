import type { Bill } from "./runtime.ts";
export const money = (n: number) => "$" + (n / 100).toFixed(2);
export function renderBill(bill?: Bill) {
	for (const type of ["legacy", "direct"] as const) {
		const article = document.getElementById(type) as HTMLElement;
		const side = bill?.[type];
		const heading = article.querySelector("h3") as HTMLElement;
		const total = document.createElement("strong");
		total.className = "amount";
		total.textContent = side ? money(side.total) : "—";
		const rows = document.createElement("dl");
		const net = document.createElement("dl");
		net.className = "merchant";
		function line(
			list: HTMLElement,
			label: string,
			cents?: number,
			detail?: string,
		) {
			const term = document.createElement("dt");
			term.textContent = label;
			if (detail) {
				const small = document.createElement("small");
				small.textContent = detail;
				term.append(small);
			}
			const value = document.createElement("dd");
			value.textContent = cents === undefined ? "—" : money(cents);
			list.append(term, value);
		}
		line(rows, "Dinner", bill?.dinner, bill?.restaurant);
		line(
			rows,
			bill?.category === "parking"
				? "Parking"
				: bill?.merchant.startsWith("Harbor Press") ||
						bill?.merchant === "Central Press"
					? "Print workshop"
					: "Local service",
			bill?.second,
			bill?.merchant,
		);
		line(rows, "Subtotal", bill?.subtotal);
		line(rows, "Platform fee", side?.fee);
		line(
			net,
			side ? side.rate + "% commission" : "Commission",
			side?.commission,
		);
		line(net, "Merchant net", side?.net);
		article.replaceChildren(heading, total, rows, net);
	}
}
