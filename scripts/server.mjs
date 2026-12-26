import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";

const mime = {
	".html": "text/html",
	".js": "text/javascript",
	".css": "text/css",
	".json": "application/json",
	".svg": "image/svg+xml",
};
export async function serve(t) {
	const root = resolve("dist");
	const server = createServer(async (req, res) => {
		try {
			const path = new URL(req.url, "http://127.0.0.1").pathname;
			const file = resolve(
				root,
				"." + (path === "/" ? "/index.html" : decodeURIComponent(path)),
			);
			const type = mime[extname(file)];
			if (!file.startsWith(root + sep) || !type) throw Error("Missing");
			const data = await readFile(file);
			res.writeHead(200, {
				"Content-Type": type + "; charset=utf-8",
				"Access-Control-Allow-Origin": "*",
			});
			res.end(data);
		} catch {
			res.writeHead(404).end();
		}
	});
	server.listen(t ? 0 : 4173, "127.0.0.1");
	await once(server, "listening");
	t?.after(() => {
		server.close();
		server.closeAllConnections();
	});
	return "http://127.0.0.1:" + server.address().port;
}
if (import.meta.main) console.log(await serve());
