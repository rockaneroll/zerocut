import type { Bill } from "./runtime.ts";
export const money = (n: number) => "$" + (n / 100).toFixed(2);

function line(
	list: HTMLElement,
	label: string,
	cents?: number,
	detail?: string,
) {
	const term = document.createElement("dt");
	term.textContent = label;
	if (detail) {
		const small = document.createElement("span");
		small.textContent = detail;
		term.append(small);
	}
	const value = document.createElement("dd");
	value.textContent = cents === undefined ? "—" : money(cents);
	list.append(term, value);
}
export function renderBill(
	selected?: Bill["category"],
	bill?: Bill,
	estimate = false,
	single = false,
) {
	for (const type of ["legacy", "direct"] as const) {
		const article = document.getElementById(type) as HTMLElement;
		article.classList.toggle(
			"long-amount",
			(bill?.legacy.total ?? 0) >= 1_000_000,
		);
		const side = bill?.[type];
		const heading = article.querySelector("h3") as HTMLElement;
		const section = document.createElement("small");
		section.textContent =
			type === "legacy" ? "01 / Assumed fees" : "02 / Direct";
		const items = document.createElement("dl");
		items.className = "lines";
		line(items, "Set dinner", bill?.dinner, bill?.restaurant);
		if (!single)
			line(
				items,
				selected === "parking"
					? "Parking"
					: selected === "service"
						? "Local service"
						: "Print workshop",
				bill?.second,
				bill?.merchant,
			);
		line(items, "Subtotal", bill?.subtotal);
		line(items, "Platform fee", side?.fee);
		const total = document.createElement("dl");
		total.className = "total";
		line(total, estimate ? "Estimate" : "You pay", side?.total);
		const net = document.createElement("dl");
		net.className =
			type === "direct" && !estimate && side?.rate === 0
				? "net commission-free"
				: "net";
		line(
			net,
			side ? side.rate + "% commission" : "Commission",
			side?.commission,
		);
		line(net, "Merchant net", side?.net);
		article.replaceChildren(section, heading, items, total, net);
	}
}
