import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const command = fileURLToPath(new URL("../../tools/ci/commands/branch-age.ts", import.meta.url));

test("branch age reads only the requested remote and preserves all refs", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "vize-branch-age-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  git("init", "-q", "--bare");
  const tree = git("mktree", "--missing");
  const commit = (date: string) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=fixture@example.org",
        "commit-tree",
        tree,
        "-m",
        "fixture",
      ],
      { cwd, encoding: "utf8", env: { ...process.env, GIT_COMMITTER_DATE: date } },
    ).trim();
  const old = commit("2001-01-01T00:00:00Z");
  const later = commit("2002-02-02T00:00:00Z");
  const recent = commit(new Date().toISOString());
  for (const [name, sha] of [
    ["upstream/main", old],
    ["upstream/feature/古い", old],
    ["upstream/another", later],
    ["upstream/current", recent],
    ["origin/unrelated", old],
  ])
    git("update-ref", `refs/remotes/${name}`, sha);
  git("symbolic-ref", "refs/remotes/upstream/HEAD", "refs/remotes/upstream/main");
  const before = git("show-ref");
  const args = [command, "--remote", "upstream", "--days", "30"];
  const report = JSON.parse(execFileSync(process.execPath, args, { cwd, encoding: "utf8" })) as {
    fetchedBranches: number;
    candidateCount: number;
    candidates: { branch: string; sha: string }[];
  };
  assert.equal(report.fetchedBranches, 4);
  assert.equal(report.candidateCount, 2);
  assert.deepEqual(
    report.candidates.map(({ branch, sha }) => [branch, sha]),
    [
      ["feature/古い", old],
      ["another", later],
    ],
  );
  assert.equal(git("show-ref"), before);
});

test("invalid thresholds and missing base refs cannot produce an empty success", () => {
  for (const args of [
    ["--days", "0"],
    ["--days", "1.5"],
    ["--remote", "*"],
    ["--base", "missing:base"],
  ]) {
    const result = spawnSync(process.execPath, [command, ...args], { encoding: "utf8" });
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /positive integer|single remote name|before reporting/);
  }
});
