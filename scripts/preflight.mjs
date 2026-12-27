import { execFile, execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { serve } from "./server.mjs";

const revision = "a5efcf59148eebb7f37a97874532f9f6d03637df";
const cwd =
	process.env.AGENTIC_WEB_DIR ||
	join(homedir(), ".cache", "zerocut", "agentic-web");
function verifiedCheckout() {
	const git = (...args) =>
		execFileSync("git", args, {
			cwd,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
			timeout: 10000,
		}).trim();
	try {
		return (
			git("rev-parse", "HEAD") === revision &&
			!git("status", "--porcelain", "--untracked-files=all")
		);
	} catch {
		return false;
	}
}
if (!verifiedCheckout()) {
	console.error(
		"FAIL: Set AGENTIC_WEB_DIR to a clean checkout of the official checker at " +
			revision,
	);
	process.exitCode = 1;
} else {
	// Pass only browser startup settings. Never forward provider credentials.
	const env = {};
	for (const name of [
		"PATH",
		"HOME",
		"TMPDIR",
		"TEMP",
		"TMP",
		"CHROME",
		"CHROME_DEVEL_SANDBOX",
		"SystemRoot",
		"USERPROFILE",
	])
		if (process.env[name]) env[name] = process.env[name];
	let stop;
	try {
		const site = await serve(
			{
				after: (close) => {
					stop = close;
				},
			},
			{ production: true },
		);
		console.log("Official checker " + revision + " on " + site);
		const { stdout, stderr } = await promisify(execFile)(
			process.execPath,
			["conformance/check_site.mjs", site + "/", "--local-site"],
			{ cwd, env, timeout: 900000, maxBuffer: 4 * 1024 * 1024 },
		);
		process.stdout.write(stdout);
		process.stderr.write(stderr);
		if (!/^Result: PASS(?:\.|$)/m.test(stdout)) process.exitCode = 1;
	} catch (e) {
		process.stdout.write(e.stdout ?? "");
		process.stderr.write(e.stderr ?? "");
		console.error(
			"FAIL: The official checker could not complete successfully.",
		);
		process.exitCode = 1;
	} finally {
		stop?.();
	}
}
