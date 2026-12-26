import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";

test("the quickstart uses the pinned runtime, real scripts and installed bin", async () => {
	const read = (path) => readFile(path, "utf8");
	const docs = await read("README.md");
	const pkg = JSON.parse(await read("package.json"));
	assert.ok(docs.includes(pkg.engines.node));
	for (const command of [
		"npm ci",
		"npm run check",
		"npm start",
		"zerocut-init",
		"--type restaurant",
		"--price",
		"--out",
	])
		assert.ok(docs.includes(command), command);
	const usage = spawnSync(
		process.execPath,
		[pkg.bin["zerocut-init"], "--help"],
		{ encoding: "utf8", timeout: 2000 },
	);
	assert.equal(usage.status, 0);
	assert.ok(usage.stdout.includes("restaurant|service|parking"));
	for (const link of docs.matchAll(/\]\(([^)]+)\)/g)) {
		if (!link[1].startsWith("https://")) assert.ok(await read(link[1]));
	}
});
test("the distribution includes the complete Apache 2.0 license", async () => {
	const data = await readFile("LICENSE");
	assert.equal(
		createHash("sha256").update(data).digest("hex"),
		"cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30",
	);
});
