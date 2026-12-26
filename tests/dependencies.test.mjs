import test from "node:test";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

test("locked packages contain only registry downloads and no funding links", async () => {
	const { packages } = JSON.parse(await readFile("package-lock.json", "utf8"));
	for (const [path, pkg] of Object.entries(packages)) {
		if (!path) continue;
		assert.ok(!pkg.funding, path);
		assert.equal(new URL(pkg.resolved).origin, "https://registry.npmjs.org");
		assert.match(pkg.integrity, /^sha512-/);
	}
});
