// Branch-only fixture capture driver; never changes the reviewed source.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const source = "ad83acba388c14d9f1a95f86dab37226cecf45f1";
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
execute("first-matrix", matrixTest, "always");
const snapshots = ["ssr", "vapor"].map((target) =>
  `crates/vize_atelier_sfc/tests/snapshots/compile_history__wildcard_exports_types_3843_${target}.snap`,
);
for (const file of snapshots) fs.copyFileSync(file, path.join(out, path.basename(file)));
execute("repeat-matrix", matrixTest, "no");
for (const file of snapshots) {
  assert.equal(sha256(fs.readFileSync(file)), sha256(fs.readFileSync(path.join(out, path.basename(file)))));
}
// Every old current-API result remains fixed, including the original DOM case.
execute("unchanged-current-history", "full_current_compile_results", "no");
run("clippy", "cargo", [
  "clippy", "--locked", "--profile", "ci", "-p", "vize_atelier_sfc",
  "--test", "compile_history", "--no-deps", "--", "-D", "warnings",
]);
assert.equal(run("tracked-diff", "git", ["diff", "--name-only"]), "");
const newFiles = run("new-files", "git", ["ls-files", "--others", "--exclude-standard"])
  .trim().split("\n").filter(Boolean).sort();
assert.deepEqual(newFiles, [...snapshots].sort(), "capture creates only the two new target oracles");
fs.writeFileSync(path.join(out, "capture.json"), JSON.stringify({
  source, tree, driver: process.env.DRIVER_SHA, result: "passed",
  snapshots: snapshots.map((file) => ({ file, sha256: sha256(fs.readFileSync(file)) })),
  existingDomSnapshotSha256: sha256(fs.readFileSync(
    "crates/vize_atelier_sfc/tests/snapshots/compile_history__c8-wildcard-exports-types-3843.snap",
  )),
  scope: "Original #3843 authored package and public SFC options on DOM, SSR and Vapor; no native acceptance or whole-history completion.",
}, null, 2) + "\n");
console.log(JSON.stringify({ result: "passed", source, tree, snapshots }));
