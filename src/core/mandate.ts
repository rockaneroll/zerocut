import { sign, verify } from "./signatures.ts";
export function nightOut(now: number) {
	const evening = new Date(now * 1000);
	evening.setHours(19, 0, 0, 0);
	const starts = Math.max(
		evening.getTime() / 1000,
		Math.floor(now / 60) * 60 + 120,
	);
	return {
		cap: 6000,
		currency: "USD",
		cancellation: "free",
		items: ["dinner", "parking"],
		starts,
		ends: starts + 10800,
		maxDistanceMeters: 500,
	};
}
type Selection = {
	id: string;
	category: string;
	price: number;
	cancellation: string;
	distanceMeters: number;
};
export type Plan = ReturnType<typeof nightOut> & { selection?: Selection };
export type Terms = Omit<Plan, "cap" | "maxDistanceMeters" | "selection"> & {
	dinner: number;
	parking?: number;
	service?: number;
	fee: number;
	total: number;
	restaurant: string;
	node: string;
	validFrom: number;
	validUntil: number;
	distanceMeters: number;
};
const integer = (n: number) => Number.isSafeInteger(n) && n >= 0;
const same = (a: unknown, b: unknown) =>
	JSON.stringify(a) === JSON.stringify(b);
const id = (name: string) =>
	typeof name === "string" && /^[a-z][a-z0-9_]{0,63}$/.test(name);
const shape = (obj: object, fields: string) =>
	Object.keys(obj).sort().join(" ") === fields;
export function validPlan(p: Plan, now: number) {
	return (
		p &&
		shape(
			p,
			"cancellation cap currency ends items maxDistanceMeters" +
				(p.selection ? " selection" : "") +
				" starts",
		) &&
		(!p.selection ||
			(shape(p.selection, "cancellation category distanceMeters id price") &&
				id(p.selection.id) &&
				integer(p.selection.price) &&
				p.selection.price > 0 &&
				["free", "none"].includes(p.selection.cancellation) &&
				integer(p.selection.distanceMeters) &&
				(p.selection.category === "restaurant" ||
					(p.selection.category === p.items[1] &&
						p.selection.distanceMeters > 0)))) &&
		integer(p.cap) &&
		p.cap > 0 &&
		integer(p.starts) &&
		integer(p.ends) &&
		p.starts >= now &&
		p.ends - p.starts === 10800 &&
		integer(p.maxDistanceMeters) &&
		p.currency === "USD" &&
		(p.cancellation === "free" || p.cancellation === "optional") &&
		(same(p.items, ["dinner"]) ||
			same(p.items, ["dinner", "parking"]) ||
			same(p.items, ["dinner", "service"]))
	);
}
export async function compile(
	holder: CryptoKey,
	agent: CryptoKey,
	plan: Plan,
	now: number,
) {
	const p = structuredClone(plan);
	if (!integer(now) || !validPlan(p, now))
		throw Error("Invalid mandate constraints");
	const claims = {
		vct: "mandate.checkout.open.1",
		jti: crypto.randomUUID(),
		iat: now,
		exp: Math.min(now + 300, p.starts + 1),
		cnf: { jwk: await crypto.subtle.exportKey("jwk", agent) },
		kya: { id: "dowhat", issuer: "local", score: 98 },
		constraints: [{ type: "urn:zerocut:night-out:1", ...p }] as const,
	};
	const signature = await sign(holder, claims, "dc+sd-jwt");
	return { claims, signature: signature + "~" };
}
export type Mandate = Awaited<ReturnType<typeof compile>>;
export function validIdentity(kya: Mandate["claims"]["kya"]) {
	return (
		!!kya &&
		shape(kya, "id issuer score") &&
		kya.id === "dowhat" &&
		kya.issuer === "local" &&
		integer(kya.score) &&
		kya.score <= 100
	);
}
export async function verifyMandate(holder: CryptoKey, m: Mandate) {
	return (
		typeof m?.signature === "string" &&
		m.signature.endsWith("~") &&
		validIdentity(m.claims?.kya) &&
		(await verify(holder, m.claims, m.signature.slice(0, -1), "dc+sd-jwt"))
	);
}
export type Violation = { rule: string; expected: unknown; observed: unknown };
export function diff(p: Plan, t: Terms, now: number): Violation[] {
	const out: Violation[] = [];
	const single = same(t?.items, ["dinner"]);
	const service = t?.items?.[1] === "service";
	const second = (service ? t?.service : t?.parking) ?? 0;
	const check = (rule: string, expected: unknown, observed: unknown) => {
		if (!same(expected, observed)) out.push({ rule, expected, observed });
	};
	if (
		!integer(now) ||
		!t ||
		!shape(
			t,
			single
				? "cancellation currency dinner distanceMeters ends fee items node restaurant starts total validFrom validUntil"
				: service
					? "cancellation currency dinner distanceMeters ends fee items node restaurant service starts total validFrom validUntil"
					: "cancellation currency dinner distanceMeters ends fee items node parking restaurant starts total validFrom validUntil",
		) ||
		!id(t.node) ||
		!id(t.restaurant) ||
		(single ? t.node !== t.restaurant : t.node === t.restaurant) ||
		![
			t.dinner,
			second,
			t.total,
			t.fee,
			t.starts,
			t.ends,
			t.validFrom,
			t.validUntil,
			t.distanceMeters,
		].every(integer) ||
		!t.dinner ||
		(!single && !second) ||
		t.total < 2
	)
		return [
			{
				rule: "SCHEMA",
				expected: "Complete quote in integer cents",
				observed: "Invalid quote",
			},
		];
	const chosen = p.selection;
	if (chosen) {
		const meal = chosen.category === "restaurant";
		check("MERCHANT", chosen.id, meal ? t.restaurant : t.node);
		check("ITEM_PRICE", chosen.price, meal ? t.dinner : second);
		if (!meal || single) {
			check("WALK", chosen.distanceMeters, t.distanceMeters);
			if (p.cancellation !== "free")
				check("CANCELLATION", chosen.cancellation, t.cancellation);
		}
	}
	check("CURRENCY", p.currency, t.currency);
	check("ITEMS", p.items, t.items);
	if (p.cancellation === "free" || !["free", "none"].includes(t.cancellation))
		check("CANCELLATION", "free", t.cancellation);
	check("WINDOW", [p.starts, p.ends], [t.starts, t.ends]);
	if (now < t.validFrom || now > p.starts)
		check("WINDOW", [t.validFrom, p.starts], now);
	if (now >= t.validUntil) check("EXPIRED", "Before " + t.validUntil, now);
	if (t.distanceMeters > p.maxDistanceMeters)
		check("DISTANCE", p.maxDistanceMeters, t.distanceMeters);
	check("SURGE", 0, t.fee);
	check("PRICE", t.dinner + second + t.fee, t.total);
	if (t.total >= p.cap) check("BUDGET", "Below " + p.cap, t.total);
	return out;
}
