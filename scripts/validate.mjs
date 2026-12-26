import { discover } from "../src/discovery.ts";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { serve } from "./server.mjs";
assert.match(
	await readFile("dist/_headers", "utf8"),
	/^\/\*\s+Access-Control-Allow-Origin: \*\s*$/,
);
const files = (await readdir("dist", { recursive: true })).filter((f) =>
	f.endsWith(".json"),
);
assert.ok(files.length, "Missing public JSON");
let close;
const origin = await serve({
	after: (fn) => {
		close = fn;
	},
});
try {
	await discover(async (file) => (await fetch(new URL(file, origin))).json());
	for (const file of files) {
		const res = await fetch(origin + "/" + file, {
			headers: { Origin: "https://example.org" },
		});
		assert.equal(res.status, 200);
		assert.equal(res.headers.get("access-control-allow-origin"), "*");
		assert.match(res.headers.get("content-type"), /^application\/json/);
		const data = await res.json();
		assert.ok(data && typeof data === "object" && !Array.isArray(data));
	}
} finally {
	close();
}
