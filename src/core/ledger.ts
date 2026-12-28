export const commissionPercent = 28;
export const platformFee = 2000;
export function comparison(
	dinner: number,
	second: number,
	fee = platformFee,
	rate = commissionPercent,
) {
	if (
		![dinner, second, fee].every(
			(n) => Number.isSafeInteger(n) && n >= 0 && n <= 100000000,
		) ||
		!Number.isInteger(rate) ||
		rate < 0 ||
		rate > 100 ||
		!dinner
	)
		throw Error("Invalid price");
	const subtotal = dinner + second;
	const commission = Math.floor((subtotal * rate + 50) / 100);
	return {
		dinner,
		second,
		subtotal,
		legacy: {
			total: subtotal + fee,
			fee,
			commission,
			rate,
			net: subtotal - commission,
		},
		direct: { total: subtotal, fee: 0, commission: 0, rate: 0, net: subtotal },
	};
}
