import test from "node:test";
import assert from "node:assert/strict";
import { validIdentity } from "../src/core/mandate.ts";
test("KYA rejects invalid or untrusted identity records", () => {
	const kya = { id: "dowhat", issuer: "local", score: 98 };
	assert.equal(validIdentity(kya), true);
	for (const patch of [
		{ score: 101 },
		{ score: -1 },
		{ issuer: "" },
		{ id: "x" },
		{ score: 0.1 },
		{ extra: true },
	])
		assert.equal(validIdentity({ ...kya, ...patch }), false);
});
