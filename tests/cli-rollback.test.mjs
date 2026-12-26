import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeKit } from "../bin/zerocut-init.mjs";

test("a write failure after file creation rolls back the entire new directory", async (t) => {
	const root = await mkdtemp(join(tmpdir(), "zc-"));
	t.after(() => rm(root, { recursive: true, force: true }));
	await assert.rejects(
		writeKit(join(root, "node"), { "one.json": "{}", "broken.json": null }),
		{ code: "ERR_INVALID_ARG_TYPE" },
	);
	assert.deepEqual(await readdir(root), []);
});
