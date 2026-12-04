// Branch-only fixture capture driver; never changes the reviewed source.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const source = "d291a94fa5d6930c2e380d9a43e422859f550ffe";
assert.equal(process.env.SOURCE_SHA, source);
assert.match(process.env.DRIVER_SHA, /^[0-9a-f]{40}$/);
const out = path.join(process.env.RUNNER_TEMP, "compiler-wildcard-target-history");
fs.mkdirSync(out, { recursive: true });
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const commands = [];
function run(label, command, args, env = {}) {
  const childEnv = { ...process.env, ...env };
  delete childEnv.INSTA_FORCE_PASS;
  const result = spawnSync(command, args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    env: childEnv,
  });
  fs.writeFileSync(path.join(out, `${label}.stdout`), result.stdout ?? "");
  fs.writeFileSync(path.join(out, `${label}.stderr`), result.stderr ?? "");
  commands.push({ label, command, args, env, clearedEnv: ["INSTA_FORCE_PASS"],
    status: result.status, signal: result.signal });
  fs.writeFileSync(path.join(out, "commands.json"), JSON.stringify(commands, null, 2) + "\n");
  if (result.error || result.status !== 0) {
    console.error(result.stdout, result.stderr);
    throw result.error ?? new Error(`${label} exited ${result.status}`);
  }
  return result.stdout;
}
assert.equal(run("source", "git", ["rev-parse", "HEAD"]).trim(), source);
const tree = run("tree", "git", ["rev-parse", "HEAD^{tree}"]).trim();
assert.equal(run("initial-status", "git", ["status", "--porcelain", "--untracked-files=no"]), "");
run("rustc", "rustc", ["-Vv"]);
run("cargo", "cargo", ["-Vv"]);
const build = run("build", "cargo", [
  "test", "--locked", "--profile", "ci", "-p", "vize_atelier_sfc",
  "--test", "compile_history", "--no-run", "--message-format=json",
]);
const selected = build.split("\n").filter(Boolean).map((line) => JSON.parse(line)).filter(
  (row) => row.reason === "compiler-artifact" && row.executable &&
    row.target.name === "compile_history" && row.target.kind.includes("test"),
);
assert.equal(selected.length, 1, "exactly one Cargo-selected integration test executable");
const artifact = selected[0];
const executableBytes = fs.readFileSync(artifact.executable);
const executable = path.join(process.env.RUNNER_TEMP, "compiler-wildcard-history-test");
fs.writeFileSync(executable, executableBytes, { mode: 0o755 });
assert.equal(sha256(fs.readFileSync(executable)), sha256(executableBytes));
fs.writeFileSync(path.join(out, "source-artifact.json"), JSON.stringify({
  source, tree, driver: process.env.DRIVER_SHA,
  lockSha256: sha256(fs.readFileSync("Cargo.lock")),
  testSourceSha256: sha256(fs.readFileSync(
    "crates/vize_atelier_sfc/tests/compile_history/wildcard_exports.rs",
  )),
  cargoArtifact: artifact,
  executable: { original: artifact.executable, copied: executable,
    bytes: executableBytes.length, sha256: sha256(executableBytes) },
}, null, 2) + "\n");
const matrixTest = "compile_history::wildcard_exports::complete_wildcard_export_results_for_each_sfc_target";
function execute(label, name, update) {
  const stdout = run(label, executable, [name, "--exact", "--nocapture"], {
    INSTA_UPDATE: update,
  });
  assert.match(stdout, /test result: ok\. 1 passed; 0 failed; 0 ignored;/);
}
execute("first-matrix", matrixTest, "no");
const snapshots = ["ssr", "vapor"].map((target) =>
  `crates/vize_atelier_sfc/tests/snapshots/compile_history__wildcard_exports_types_3843_${target}.snap`,
);
const expectedHashes = [
  "589aeed5c25bdfbb291c0f41cd6c18853f40fdcc8db31b5aabea4996d42c41b2",
  "731d6270618af8a6c639a223c440239880f16ad44f2f6d17e89c90bb7bfb1c19",
];
for (const [index, file] of snapshots.entries()) {
  assert.equal(sha256(fs.readFileSync(file)), expectedHashes[index]);
  fs.copyFileSync(file, path.join(out, path.basename(file)));
}
execute("repeat-matrix", matrixTest, "no");
for (const file of snapshots) {
  assert.equal(sha256(fs.readFileSync(file)), sha256(fs.readFileSync(path.join(out, path.basename(file)))));
}
// Every old current-API result remains fixed, including the original DOM case.
execute("unchanged-current-history", "full_current_compile_results", "no");
const units = run("original-resolver-contracts", "cargo", [
  "test", "--locked", "--profile", "ci", "-p", "vize_atelier_sfc", "--lib",
  "script::context::external_types::resolution::", "--", "--nocapture",
], { INSTA_UPDATE: "no" });
assert.match(units, /test result: ok\. [1-9]\d* passed; 0 failed; 0 ignored;/);
for (const contract of [
  "captures_the_wildcard_segment",
  "prefers_the_most_specific_pattern",
  "ignores_condition_keys_and_unmatched_patterns",
  "a_more_specific_null_pattern_blocks_the_subpath",
  "an_exact_null_key_blocks_the_subpath",
  "an_exact_key_without_types_does_not_borrow_from_a_wildcard",
  "an_unexported_subpath_stays_unmatched",
  "subpath_falls_back_to_wildcard_exports_types",
  "subpath_excluded_by_a_null_export_is_not_resolved",
]) assert(units.includes(`::${contract} ... ok`), `missing original unit contract: ${contract}`);
run("clippy", "cargo", [
  "clippy", "--locked", "--profile", "ci", "-p", "vize_atelier_sfc",
  "--test", "compile_history", "--no-deps", "--", "-D", "warnings",
]);
assert.equal(run("tracked-diff", "git", ["diff", "--name-only"]), "");
const newFiles = run("new-files", "git", ["ls-files", "--others", "--exclude-standard"])
  .trim().split("\n").filter(Boolean).sort();
assert.deepEqual(newFiles, [], "qualification must not create or update any oracle");
fs.writeFileSync(path.join(out, "capture.json"), JSON.stringify({
  source, tree, driver: process.env.DRIVER_SHA, result: "passed",
  snapshots: snapshots.map((file) => ({ file, sha256: sha256(fs.readFileSync(file)) })),
  existingDomSnapshotSha256: sha256(fs.readFileSync(
    "crates/vize_atelier_sfc/tests/snapshots/compile_history__c8-wildcard-exports-types-3843.snap",
  )),
  scope: "Original #3843 authored package and public SFC options on DOM, SSR and Vapor; no native acceptance or whole-history completion.",
}, null, 2) + "\n");
console.log(JSON.stringify({ result: "passed", source, tree, snapshots }));
