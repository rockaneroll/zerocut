export const commissionPercent = 28;
export const platformFee = 2000;
export function comparison(dinner: number, second: number, fee = platformFee) {
	if (
		![dinner, second, fee].every(
			(n) => Number.isSafeInteger(n) && n >= 0 && n <= 100000000,
		) ||
		!dinner ||
		!second
	)
		throw Error("Invalid price");
	const subtotal = dinner + second;
	const commission = Math.floor((subtotal * commissionPercent + 50) / 100);
	return {
		dinner,
		second,
		subtotal,
		legacy: {
			total: subtotal + fee,
			fee,
			commission,
			rate: commissionPercent,
			net: subtotal - commission,
		},
		direct: { total: subtotal, fee: 0, commission: 0, rate: 0, net: subtotal },
	};
}
