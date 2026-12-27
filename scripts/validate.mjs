import { discover } from "../src/discovery.ts";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { serve } from "./server.mjs";
const headers = (await readFile("dist/_headers", "utf8")).trim().split("\n");
assert.deepEqual(
	headers.map((line) => line.split(": ")[0]),
	[
		"/*",
		"  Access-Control-Allow-Origin",
		"  Content-Security-Policy",
		"  X-Content-Type-Options",
		"  Referrer-Policy",
	],
);
assert.equal(headers[1], "  Access-Control-Allow-Origin: *");
assert.ok(
	headers[2].startsWith("  Content-Security-Policy: default-src 'none';"),
);
assert.equal(headers[3], "  X-Content-Type-Options: nosniff");
assert.equal(headers[4], "  Referrer-Policy: no-referrer");
const files = (await readdir("dist", { recursive: true })).filter((f) =>
	f.endsWith(".json"),
);
assert.ok(files.length, "Missing public JSON");
let close;
const origin = await serve(
	{
		after: (fn) => {
			close = fn;
		},
	},
	{ production: true },
);
try {
	await discover(async (file) => (await fetch(new URL(file, origin))).json());
	for (const file of ["", ...files]) {
		const res = await fetch(origin + "/" + file, {
			headers: { Origin: "https://example.org" },
		});
		assert.equal(res.status, 200);
		assert.equal(res.headers.get("access-control-allow-origin"), "*");
		for (const line of headers.slice(1)) {
			const [name, value] = line.trim().split(": ");
			assert.equal(res.headers.get(name), value);
		}
		if (!file) {
			assert.match(res.headers.get("content-type"), /^text\/html/);
			await res.text();
			continue;
		}
		assert.match(res.headers.get("content-type"), /^application\/json/);
		const data = await res.json();
		assert.ok(data && typeof data === "object" && !Array.isArray(data));
	}
} finally {
	close();
}
