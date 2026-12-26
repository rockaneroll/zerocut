import { once } from "node:events";
import { lstat, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { merchantQuote } from "../src/peer.ts";

// Serve an immutable snapshot of just the three documents consumed by the browser.
export async function servePeer(folder, t) {
	const files = new Map();
	const quote = await merchantQuote(async (name) => {
		const path = join(folder, name);
		const info = await lstat(path);
		if (!info.isFile() || info.size > 32768) throw Error("Invalid peer file");
		const value = JSON.parse(await readFile(path, "utf8"));
		files.set("/" + name, JSON.stringify(value));
		return value;
	});
	const server = createServer((req, res) => {
		const data = files.get(req.url);
		if (!data || req.method !== "GET") return res.writeHead(404).end();
		res.writeHead(200, {
			"Content-Type": "application/json",
			"Access-Control-Allow-Origin": "*",
			"Cache-Control": "no-store",
		});
		res.end(data);
	});
	server.listen(t ? 0 : 4174, "127.0.0.1");
	await once(server, "listening");
	t?.after(() => {
		server.close();
		server.closeAllConnections();
	});
	const origin = "http://127.0.0.1:" + server.address().port;
	if (!t) console.log("Merchant URL", origin + "/" + quote.id);
	return origin;
}
if (import.meta.main)
	try {
		await servePeer(process.argv[2]);
	} catch {
		console.error(
			"Provide a valid merchant directory and check that port 4174 is free.",
		);
		process.exitCode = 1;
	}
