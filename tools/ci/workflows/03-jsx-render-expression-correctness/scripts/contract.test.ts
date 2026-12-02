import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { Commands } from "./commands.ts";
import {
  hash,
  listedTests,
  read,
  repairDiffArgs,
  rustResults,
  verifyRepairStep,
  type RustCase,
} from "./contract.ts";

const spec: RustCase = {
  id: "focused",
  package: "vize_l2",
  selector: ["--test", "render_expr"],
  exact: 1,
  required: ["real_case"],
};
const successful =
  "test real_case ... ok\n\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s\n";
test("case census requires every selected name and refuses zero, filtered, truncated or new ignored results", () => {
  assert.deepEqual(listedTests("real_case: test\n\n1 test, 0 benchmarks\n"), ["real_case"]);
  assert.deepEqual(rustResults(successful, ["real_case"], spec, process.cwd()), [
    { name: "real_case", outcome: "ok", reason: null },
  ]);
  for (const text of [
    "",
    successful.replace("0 filtered out", "1 filtered out"),
    successful.replace("test real_case ... ok\n", ""),
    successful.replace("test real_case ... ok", "test other ... ok"),
    successful
      .replace("test real_case ... ok", "test real_case ... ignored, new reason")
      .replace("1 passed; 0 failed; 0 ignored", "0 passed; 0 failed; 1 ignored"),
  ])
    assert.throws(() => rustResults(text, ["real_case"], spec, process.cwd()));
  assert.throws(() => listedTests("0 tests, 0 benchmarks\n"));
});
test("failed commands retain exact argv, both raw streams and nonzero outcome without retry", async () => {
  const evidence = fs.mkdtempSync(path.join(os.tmpdir(), "jsx-correctness-command-"));
  try {
    const runner = new Commands(evidence, process.env);
    const argv = [
      process.execPath,
      "-e",
      "process.stdout.write('actual stdout');process.stderr.write('actual stderr');process.exitCode=3",
    ];
    const row = await runner.run("constructed-failure", argv, process.cwd());
    assert.equal(row.status, 3);
    assert.equal(row.error, null);
    assert.equal(row.signal, null);
    assert.equal(fs.readFileSync(row.stdout, "utf8"), "actual stdout");
    assert.equal(fs.readFileSync(row.stderr, "utf8"), "actual stderr");
    assert.deepEqual(read(path.join(evidence, "commands.json")), [{ ...row, argv }]);
    assert.equal(runner.rows.length, 1);
  } finally {
    fs.rmSync(evidence, { recursive: true, force: true });
  }
});
test("causal repair custody is independent of Git abbreviation and rejects changed paths, hashes and inverse trees", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "jsx-repair-control-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
  try {
    git("init", "--quiet");
    git("config", "user.name", "Repair control");
    git("config", "user.email", "repair-control@example.invalid");
    fs.writeFileSync(path.join(root, "source.txt"), "original source\n");
    git("add", "source.txt");
    git("commit", "--quiet", "-m", "test: original source");
    const baselineRef = git("rev-parse", "HEAD").toString().trim();
    const baselineTree = git("rev-parse", "HEAD^{tree}").toString().trim();
    fs.writeFileSync(path.join(root, "source.txt"), "reviewed source\n");
    git("add", "source.txt");
    git("commit", "--quiet", "-m", "fix: reviewed source");
    const candidateRef = git("rev-parse", "HEAD").toString().trim();
    const candidateTree = git("rev-parse", "HEAD^{tree}").toString().trim();
    const row = {
      baselineRef,
      baselineTree,
      candidateRef,
      candidateTree,
      changedPaths: ["source.txt"],
      scope: "constructed source-only control",
      patchArgs: repairDiffArgs,
      forwardPatchSha256: hash(git(...repairDiffArgs, baselineRef, candidateRef, "--")),
      inversePatchSha256: hash(git(...repairDiffArgs, candidateRef, baselineRef, "--")),
    };
    const originalStatus = git("status", "--porcelain=v1").toString();
    for (const abbreviation of ["7", "40", "auto"]) {
      git("config", "core.abbrev", abbreviation);
      const actual = verifyRepairStep(row, root);
      assert.equal(actual.appliedInverseTree, baselineTree);
      assert.equal(actual.appliedForwardTree, candidateTree);
    }
    for (const changed of [
      { changedPaths: ["unreviewed.txt"] },
      { forwardPatchSha256: "0".repeat(64) },
      { inversePatchSha256: "0".repeat(64) },
      { baselineTree: candidateTree },
      { candidateTree: baselineTree },
      { baselineRef: candidateRef },
    ])
      assert.throws(() => verifyRepairStep({ ...row, ...changed }, root));
    assert.equal(git("status", "--porcelain=v1").toString(), originalStatus);
    assert.equal(git("rev-parse", "HEAD").toString().trim(), candidateRef);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
