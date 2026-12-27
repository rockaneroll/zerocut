import { execFileSync } from "node:child_process";
import { lstat, readFile } from "node:fs/promises";

const roots = new Set([
	".gitignore",
	"merchant/index.html",
	"merchant/style.css",
	".npmrc",
	".nvmrc",
	"LICENSE",
	"README.md",
	"package.json",
	"package-lock.json",
	"tsconfig.json",
	".github/workflows/check.yml",
	".github/workflows/pages.yml",
]);
const source =
	/^(?:(?:src|tests|scripts|bin)\/(?:[\w-]+\/)*[\w.-]+\.(?:mjs|ts)|docs\/[\w-]+\.md|public\/(?:_headers|[\w.-]+\.(?:css|html|svg|json)))$/;
const sensitive =
	/\p{Script=Han}|[\\/](?:Users|home)[\\/]|-----BEGIN [A-Z ]*PRIVATE KEY|gh[pousr]_[a-z0-9]{25,}|github_pat_\w{40,}|sk-[\w-]{18,}|AKIA[A-Z0-9]{16}|co[-]authored-by\s*:|\w+\[bot\]/iu;
function checkName(file) {
	if (!roots.has(file) && !source.test(file))
		throw Error("Unexpected distribution file. Check the source list.");
}
export function checkSource(file, body) {
	checkName(file);
	if (body.includes("\0") || sensitive.test(body))
		throw Error("Review distribution text in " + file);
}
if (import.meta.main) {
	const files = execFileSync("git", ["ls-files", "--cached", "-z"], {
		encoding: "utf8",
	})
		.split("\0")
		.filter(Boolean);
	if (!files.length) throw Error("No tracked source files");
	for (const file of files) {
		checkName(file);
		if (!(await lstat(file)).isFile())
			throw Error("Expected a regular source file");
		checkSource(file, await readFile(file, "utf8"));
	}
}
