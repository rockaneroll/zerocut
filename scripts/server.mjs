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
export async function serve(
	t,
	{ production = false, root: folder = "dist", port = 4173 } = {},
) {
	const root = resolve(folder);
	const [route, ...lines] = (await readFile(resolve(root, "_headers"), "utf8"))
		.trim()
		.split("\n");
	const headers = {};
	if (route !== "/*") throw Error("Expected one global header policy");
	for (const line of lines) {
		const parts = /^ {2}([A-Za-z-]+): (.+)$/.exec(line);
		if (!parts || Object.hasOwn(headers, parts[1]))
			throw Error("Invalid static header");
		headers[parts[1]] = parts[2];
	}
	const expose = headers["Access-Control-Expose-Headers"];
	if (
		!headers["Content-Security-Policy"] ||
		headers["Access-Control-Allow-Origin"] !== "*" ||
		headers["Referrer-Policy"] !== "no-referrer" ||
		headers["X-Content-Type-Options"] !== "nosniff" ||
		(expose !== undefined && expose !== "Access-Control-Allow-Origin") ||
		lines.length !== (expose ? 5 : 4)
	)
		throw Error("Invalid static header policy");
	if (!production) {
		// The development server supports custom HTTPS routers and ephemeral peer ports.
		headers["Content-Security-Policy"] =
			headers["Content-Security-Policy"].replaceAll(
				"http://127.0.0.1:4174",
				"http://127.0.0.1:* http://localhost:*",
			) + " https:";
	}
	const server = createServer(async (req, res) => {
		try {
			const path = new URL(req.url, "http://127.0.0.1").pathname;
			const file = resolve(
				root,
				"." + (path === "/" ? "/index.html" : decodeURIComponent(path)),
			);
			const type = mime[extname(file)];
			if (!file.startsWith(root + sep) || !type) throw Error("Missing");
			let data = await readFile(file);
			if (!production && file === resolve(root, "index.html")) {
				data = Buffer.from(
					data
						.toString()
						.replace('<html lang="en">', '<html lang="en" data-local-preview>'),
				);
			}
			res.writeHead(200, {
				"Content-Type": type + "; charset=utf-8",
				...headers,
			});
			res.end(data);
		} catch {
			res.writeHead(404).end();
		}
	});
	server.listen(t ? 0 : port, "127.0.0.1");
	await once(server, "listening");
	t?.after(() => {
		server.close();
		server.closeAllConnections();
	});
	return "http://127.0.0.1:" + server.address().port;
}
if (import.meta.main)
	console.log(
		await serve(undefined, {
			production: !process.argv.includes("--development"),
		}),
	);
