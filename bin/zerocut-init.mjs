#!/usr/bin/env node
import { parseArgs } from "node:util";
import { mkdir, open, unlink, rmdir } from "node:fs/promises";
import { join } from "node:path";
import { storefrontFiles } from "../dist/storefront.js";
import { kit } from "../dist/builder.js";

const usage =
	'zerocut-init --name "Oak & Pine" --type restaurant|service|parking --price 18.50 --out node [--cancellation free|none] [--distance meters] [--storefront]';
async function main() {
	const { values: v } = parseArgs({
		options: {
			name: { type: "string" },
			type: { type: "string" },
			price: { type: "string" },
			distance: { type: "string", default: "180" },
			out: { type: "string" },
			cancellation: { type: "string", default: "free" },
			help: { type: "boolean" },
			storefront: { type: "boolean" },
		},
	});
	if (v.help) {
		console.log(usage);
		return;
	}
	if (!v.name || !v.type || !v.price || !v.out)
		throw Error("Missing arguments");
	const files = (v.storefront ? storefrontFiles : kit)({
		name: v.name,
		category: v.type,
		price: v.price,
		distance: v.distance,
		cancellation: v.cancellation,
	});
	await writeKit(v.out, files);
	console.log(
		v.storefront
			? "Created eight files for a simulated storefront."
			: "Validated six files for a simulated merchant node.",
	);
}
export async function writeKit(out, files) {
	await mkdir(out);
	const created = [];
	try {
		for (const [file, text] of Object.entries(files)) {
			const path = join(out, file);
			const handle = await open(path, "wx");
			created.push(path);
			try {
				await handle.writeFile(text);
			} finally {
				await handle.close();
			}
		}
	} catch (e) {
		await Promise.allSettled(created.map((p) => unlink(p)));
		await rmdir(out).catch(() => {});
		throw e;
	}
}
if (import.meta.main)
	try {
		await main();
	} catch (e) {
		console.error(
			e.code === "EEXIST"
				? "Destination already exists. Choose a new directory."
				: "Could not create the node. Check the input and destination.\n" +
						usage,
		);
		process.exitCode = 1;
	}
