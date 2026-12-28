import type { Terms, Violation } from "./core/mandate.ts";
import type { Listing } from "./discovery.ts";
import { ChangedOffer, loadPeer } from "./peer.ts";

export class QuoteConflict extends Error {
	readonly issues: Violation[];
	constructor(issues: Violation[]) {
		super("Quote changed");
		this.issues = issues;
	}
}

// Only previously approved URLs can be read. A failed read invalidates the offer.
export async function refresh(
	expected: Listing,
	address: string,
	terms?: Terms,
) {
	let observed: Listing;
	try {
		observed = await loadPeer(address);
	} catch (error) {
		if (!(error instanceof ChangedOffer))
			throw new QuoteConflict([
				{
					rule: "SOURCE",
					expected: "Published quote",
					observed: "Unavailable",
				},
			]);
		observed = error.observed;
	}
	compareOffer(expected, observed, terms);
	return observed;
}
function compareOffer(expected: Listing, observed: Listing, terms?: Terms) {
	const issues: Violation[] = [];
	const fields = {
		id: "MERCHANT",
		name: "NAME",
		category: "CATEGORY",
		price: "ITEM_PRICE",
		fee: "SURGE",
		cancellation: "CANCELLATION",
		distanceMeters: "WALK",
	};
	for (const key of Object.keys(fields) as (keyof Listing)[]) {
		if (expected[key] !== observed[key])
			issues.push({
				rule: fields[key],
				expected: expected[key],
				observed: observed[key],
			});
	}
	if (terms) {
		const total =
			terms.total +
			observed.price -
			expected.price +
			observed.fee -
			expected.fee;
		if (total !== terms.total)
			issues.push({ rule: "TOTAL", expected: terms.total, observed: total });
		if (Date.now() / 1000 >= terms.validUntil)
			issues.push({
				rule: "EXPIRED",
				expected: "Valid quote",
				observed: "Expired",
			});
	}
	if (issues.length) throw new QuoteConflict(issues);
}

// Test changes affect a copy of the listing only. The original signed offer is immutable.
export function confirmTerms(node: Listing, terms: Terms, change = "") {
	const observed = { ...node };
	switch (change) {
		case "price":
			observed.price += 100;
			break;
		case "policy":
			observed.cancellation = node.cancellation === "free" ? "none" : "free";
			break;
		case "fee":
			observed.fee += 200;
			break;
		case "merchant":
			observed.id = "replacement_" + node.id;
			break;
		case "expiry":
			terms = { ...terms, validUntil: 0 };
			break;
		case "":
			break;
		default:
			throw Error("Invalid test case");
	}
	compareOffer(node, observed, terms);
}
