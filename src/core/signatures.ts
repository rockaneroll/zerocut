const encoder = new TextEncoder();
const algorithm = { name: "ECDSA", hash: "SHA-256" };
export const keys = () =>
	crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, [
		"sign",
		"verify",
	]);
export const base64 = (bytes: Uint8Array) =>
	btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
const url = (bytes: Uint8Array) =>
	base64(bytes).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const encode = (data: unknown) => url(encoder.encode(JSON.stringify(data)));
const input = (claims: unknown, typ: string) =>
	[encode({ alg: "ES256", typ }), encode(claims)].join(".");
export async function sign(key: CryptoKey, claims: unknown, typ: string) {
	const data = input(claims, typ);
	const sig = await crypto.subtle.sign(algorithm, key, encoder.encode(data));
	return [data, url(new Uint8Array(sig))].join(".");
}
export async function verify(
	key: CryptoKey,
	claims: unknown,
	token: string,
	typ: string,
) {
	try {
		const data = input(claims, typ);
		const raw = token.split(".")[2];
		if (raw?.length !== 86) return false;
		const bytes = Uint8Array.from(
			atob(raw.replaceAll("-", "+").replaceAll("_", "/")),
			(c) => c.charCodeAt(0),
		);
		if (token !== [data, url(bytes)].join(".")) return false;
		return await crypto.subtle.verify(
			algorithm,
			key,
			bytes,
			encoder.encode(data),
		);
	} catch {
		return false;
	}
}
