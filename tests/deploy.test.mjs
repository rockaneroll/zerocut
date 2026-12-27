import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
test("Pages publishes only a verified reviewed main build with isolated deployment permissions", async () => {
	const workflow = await readFile(".github/workflows/pages.yml", "utf8");
	for (const text of [
		"workflow_dispatch",
		"github.ref == 'refs/heads/main'",
		"persist-credentials: false",
		"commit.verification.verified",
		"merge_commit_sha",
		"conclusion",
		"npm run build:pages",
		"path: release/",
		"pages: write",
		"id-token: write",
		"needs: build",
		"github-pages",
	])
		assert.ok(workflow.includes(text), text);
	assert.deepEqual(
		workflow
			.split("\n")
			.map((line) => line.trim())
			.filter((line) => line.startsWith("path:")),
		["path: release/"],
	);
	assert.equal(workflow.match(/actions\/upload-pages-artifact@/g)?.length, 1);
	assert.doesNotMatch(
		workflow,
		/secrets\.|pull_request_target|contents: write|pull_request:|\.env/,
	);
	assert.equal(
		workflow.match(/uses: actions\/[\w-]+@[a-f\d]{40}\b/g)?.length,
		4,
	);
	assert.ok(
		workflow.indexOf("pages: write") > workflow.indexOf("needs: build"),
	);
});
test("release notes identify both addresses and the shared trust boundary", async () => {
	for (const file of [
		"README.md",
		"docs/peers.md",
		"docs/submission-checklist.md",
	]) {
		const text = await readFile(file, "utf8");
		for (const path of ["zerocut/", "zerocut/merchant/"])
			assert.ok(text.includes("https://rockaneroll.github.io/" + path), file);
	}
	const policy = await readFile("docs/peers.md", "utf8");
	for (const term of [
		"same origin",
		"frame-ancestors",
		"nosniff",
		"no-referrer",
		"request ID",
	])
		assert.ok(policy.includes(term), term);
});
test("the deployment gate rejects missing review, drift and unsuccessful checks", async () => {
	const { spawnSync } = await import("node:child_process");
	const workflow = await readFile(".github/workflows/pages.yml", "utf8");
	const gate = workflow.split("run: |\n")[1].split("\n      - uses:")[0];
	assert.ok(gate.includes("Reviewed-tree: "));
	const fake = `
 gh(){
  case "$2" in
   */commits/main) echo mainsha;;
   */pulls) printf 'mainsha\\theadsha\\n';;
   */check-runs) echo "$CHECK";;
   */commits/headsha)
    case "$4" in
     *message*) echo "Reviewed-tree: $REVIEW";;
     *) echo "$TREE";;
    esac;;
   */commits/mainsha) echo current;;
   *) exit 2;;
  esac
 }
 `;
	for (const [review, tree, check, ok] of [
		["current", "current", "success", true],
		["", "current", "success", false],
		["old", "current", "success", false],
		["old", "old", "success", false],
		["current", "current", "failure", false],
	]) {
		const run = spawnSync("bash", ["-c", fake + gate], {
			timeout: 3000,
			env: {
				PATH: process.env.PATH,
				GITHUB_REPOSITORY: "example",
				GITHUB_SHA: "mainsha",
				REVIEW: review,
				TREE: tree,
				CHECK: check,
			},
		});
		assert.equal(run.status === 0, ok);
	}
});
