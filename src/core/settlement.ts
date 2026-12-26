import {
	compile,
	diff,
	verifyMandate,
	type Mandate,
	type Plan,
	type Terms,
	type Violation,
} from "./mandate.ts";
import { base64, keys, sign, verify } from "./signatures.ts";

type Leg = "quote" | "booking";
const network = "eip155:84532";
const asset = "0x0000000000000000000000000000000000000001";
const payTo = "0x0000000000000000000000000000000000000002";
const artifact = {
	type: "object",
	properties: { format: { const: "jws" }, signature: { type: "string" } },
	required: ["format", "signature"],
};
const extension = (name: string, value: unknown) => ({
	"offer-receipt": {
		info: { [name]: value },
		schema: {
			type: "object",
			properties: {
				[name]:
					name === "offers" ? { type: "array", items: artifact } : artifact,
			},
			required: [name],
		},
	},
});
function frame(header: string, body: unknown) {
	return {
		header,
		value: base64(new TextEncoder().encode(JSON.stringify(body))),
		body,
	};
}
type Frame = ReturnType<typeof frame>;
const centsFor = (leg: Leg, t: Terms) => (leg === "quote" ? 1 : t.total - 1);
function payment(leg: Leg, mandate: string, t: Terms) {
	const resource = {
		url: "https://karpak.example/" + t.node + "/" + leg,
		mimeType: "application/json",
		description: "Simulated " + leg,
	};
	const accepted = {
		scheme: "exact",
		network,
		asset,
		payTo,
		amount: String(BigInt(centsFor(leg, t)) * 10000n),
		maxTimeoutSeconds: 60,
		extra: { simulation: true },
	};
	const claims = {
		version: 1,
		resourceUrl: resource.url,
		...accepted,
		validUntil: t.validUntil,
		mandate,
		terms: t,
	};
	return { resource, accepted, claims };
}
function challenge(leg: Leg, mandate: string, t: Terms, signature: string) {
	const { resource, accepted } = payment(leg, mandate, t);
	const offers = [{ format: "jws", acceptIndex: 0, signature }];
	return {
		status: 402,
		terms: t,
		signature,
		body: {
			x402Version: 2,
			resource,
			accepts: [accepted],
			extensions: extension("offers", offers),
		},
	};
}
type Offer = ReturnType<typeof challenge>;
type Receipt = {
	signature: string;
	claims: {
		version: number;
		mandate: string;
		network: string;
		resourceUrl: string;
		payer: string;
		issuedAt: number;
		transaction: string;
		cents: number;
		offer: string;
	};
};
export async function verifyReceipt(
	node: CryptoKey,
	r: Receipt,
	mandate: string,
) {
	return (
		r?.claims?.mandate === mandate &&
		(await verify(node, r.claims, r.signature, "x402-receipt+jwt"))
	);
}
function decline(violations: Violation[], frames: Frame[] = []) {
	return {
		ok: false as const,
		conflict: { decision: "DECLINE", violations },
		frames,
	};
}
const failure = (rule: string) =>
	decline([
		{ rule, expected: "Valid unused authorization", observed: "Rejected" },
	]);

// Both legs share one in-memory commit point. Nothing here calls a wallet or an external facilitator.
export async function session(clock = () => Math.floor(Date.now() / 1000)) {
	const [holder, agent, node] = await Promise.all([keys(), keys(), keys()]);
	const locked = new Set<string>();
	let spent = 0;
	async function issue(leg: Leg, id: string, t: Terms) {
		const data = payment(leg, id, t);
		const signature = await sign(
			node.privateKey,
			data.claims,
			"x402-offer+jwt",
		);
		return challenge(leg, id, t, signature);
	}
	async function submit(
		mandate: Mandate,
		offer: Offer,
		beforeStage?: (stage: Leg) => void,
	) {
		if (!mandate?.claims?.jti || !offer) return failure("MISSING");
		const m = structuredClone(mandate);
		const q = structuredClone(offer);
		const id = m.claims.jti;
		if (locked.has(id)) return failure("DUPLICATE");
		locked.add(id);
		let committed = false;
		try {
			if (!(await verifyMandate(holder.publicKey, m)))
				return failure("SIGNATURE");
			const { iat, exp, constraints } = m.claims;
			const plan = constraints[0];
			const t = q.terms;
			const frames: Frame[] = [];
			const receipts: Receipt[] = [];
			for (const leg of ["quote", "booking"] as const) {
				const current = leg === "quote" ? q : await issue(leg, id, t);
				const { claims, accepted, resource } = payment(leg, id, t);
				if (
					JSON.stringify(current) !==
						JSON.stringify(challenge(leg, id, t, current.signature)) ||
					!(await verify(
						node.publicKey,
						claims,
						current.signature,
						"x402-offer+jwt",
					))
				)
					return failure("OFFER");
				frames.push(frame("PAYMENT-REQUIRED", current.body));
				const now = clock();
				if (now < iat || now >= exp) return failure("MANDATE_WINDOW");
				const problems = diff(plan, t, now);
				if (problems.length)
					return decline(
						problems,
						frames.filter((f) => f.header === "PAYMENT-REQUIRED"),
					);
				beforeStage?.(leg);
				const authorization = {
					mandate: id,
					offer: current.signature,
					accepted,
					resource,
				};
				const signature = await sign(
					agent.privateKey,
					authorization,
					"x402-payment+jwt",
				);
				if (
					!(await verify(
						agent.publicKey,
						authorization,
						signature,
						"x402-payment+jwt",
					))
				)
					return failure("PAYMENT");
				frames.push(
					frame("PAYMENT-SIGNATURE", {
						x402Version: 2,
						resource,
						accepted,
						payload: { signature, simulation: true },
					}),
				);
				const transaction = crypto.randomUUID();
				const receiptClaims = {
					version: 1,
					mandate: id,
					network,
					resourceUrl: resource.url,
					payer: "dowhat",
					issuedAt: now,
					transaction,
					cents: centsFor(leg, t),
					offer: current.signature,
				};
				const receipt = {
					claims: receiptClaims,
					signature: await sign(
						node.privateKey,
						receiptClaims,
						"x402-receipt+jwt",
					),
				};
				if (!(await verifyReceipt(node.publicKey, receipt, id)))
					return failure("RECEIPT");
				receipts.push(receipt);
				frames.push(
					frame("PAYMENT-RESPONSE", {
						success: true,
						transaction,
						network,
						payer: "dowhat",
						extensions: extension("receipt", {
							format: "jws",
							signature: receipt.signature,
						}),
					}),
				);
			}
			const finalTime = clock();
			if (
				finalTime < iat ||
				finalTime >= exp ||
				diff(plan, t, finalTime).length
			)
				return failure("WINDOW");
			spent += t.total;
			committed = true;
			return { ok: true as const, frames, receipts, total: t.total };
		} catch {
			return failure("ROLLBACK");
		} finally {
			if (!committed) locked.delete(id);
		}
	}
	return {
		holder: holder.publicKey,
		node: node.publicKey,
		get spent() {
			return spent;
		},
		compile: (plan: Plan) =>
			compile(holder.privateKey, agent.publicKey, plan, clock()),
		offer: (m: Mandate, t: Terms) =>
			issue("quote", m.claims.jti, structuredClone(t)),
		submit,
	};
}
