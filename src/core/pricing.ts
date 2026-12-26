export const network = "eip155:84532";
const asset = "0x0000000000000000000000000000000000000001";
const payTo = "0x0000000000000000000000000000000000000002";
export function requirement(cents: number) {
	return {
		scheme: "exact",
		network,
		asset,
		payTo,
		amount: String(BigInt(cents) * 10000n),
		maxTimeoutSeconds: 60,
		extra: { simulation: true },
	};
}
