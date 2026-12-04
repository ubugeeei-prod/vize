import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";

const BASE = "70d043ca33307ce285157ed39a3f9ddc9bd62e4f";
const PREVIOUS = "aed304a388bcf2adfb65d1b0a45ff682a01e08a5";
const HEAD = "870fe6fe1b68ba115c96a8a777af993ad0964d70";
const CONTROL = "tests/tooling/davinci-canonical-corpus-leaf-refusal.test.ts";
const FIXTURE = "tests/tooling/support/canonical-leaf-fixture.ts";
const ORIGINAL = "tests/tooling/fixtures/canonical_corpus_collector_original.rs";
const tests = [
  CONTROL,
  "tests/tooling/davinci-canonical-corpus-leaf-io.test.ts",
  "tests/tooling/davinci-canonical-corpus-native-walk.test.mjs",
  "tests/tooling/davinci-canonical-corpus-kernel-prefix.test.ts",
  "tests/tooling/davinci-canonical-corpus-recapture-census.test.ts",
  "tests/tooling/davinci-canonical-corpus-recapture-archive.test.ts",
  "tests/tooling/davinci-canonical-corpus-recapture.test.ts",
  "tests/tooling/davinci-canonical-corpus-native-archive.test.mjs",
];
const owners = [
  "tools/support/compat/github/canonical-corpus-native-walk.ts",
  "tools/support/compat/github/canonical-corpus-logical-walk.ts",
  "tools/support/compat/github/canonical-corpus-types.ts",
  "tools/support/compat/github/canonical-corpus-recapture.ts",
  "tools/support/compat/github/canonical-corpus-finite-walk.mjs",
  "tools/support/compat/github/canonical-corpus-leaf-refusal.ts",
  "tools/support/compat/github/canonical-corpus-leaf-archive.ts",
  "tools/support/compat/github/canonical-corpus-native-contract.ts",
  ORIGINAL,
];
const root = process.cwd();
const out = path.join(root, "kernel-leaf-qualification");
fs.mkdirSync(out, { recursive: true });
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const save = (name, value) =>
  fs.writeFileSync(path.join(out, name), JSON.stringify(value) + "\n", { flag: "wx" });
function git(cwd, args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}
function run(command, args, cwd, label) {
  const result = spawnSync(command, args, { cwd, encoding: null, maxBuffer: 64 << 20 });
  for (const stream of ["stdout", "stderr"])
    fs.writeFileSync(path.join(out, `${label}.${stream}`), result[stream] ?? Buffer.alloc(0), {
      flag: "wx",
    });
  save(`${label}.process.json`, {
    command,
    args,
    cwd,
    status: result.status,
    signal: result.signal,
    error: result.error?.message,
  });
  return {
    ...result,
    text: stripVTControlCharacters(
      Buffer.concat([result.stdout ?? Buffer.alloc(0), result.stderr ?? Buffer.alloc(0)]).toString(
        "utf8",
      ),
    ),
  };
}
function sourceFiles(cwd) {
  return owners.map((file) => {
    const physical = path.join(cwd, file);
    return { file, sha256: fs.existsSync(physical) ? digest(fs.readFileSync(physical)) : null };
  });
}
save("campaign.json", {
  base: BASE,
  previous: PREVIOUS,
  head: HEAD,
  driver: git(path.join(root, "driver"), ["rev-parse", "HEAD"]),
  scriptSha256: digest(fs.readFileSync(new URL(import.meta.url))),
  kind: "deterministic authored counterexample; no real-corpus or original-event causal credit",
  host: {
    platform: process.platform,
    release: os.release(),
    arch: process.arch,
    node: process.version,
    tmpdir: os.tmpdir(),
    realTmpdir: fs.realpathSync(os.tmpdir()),
  },
});
const rust = run("rustc", ["-vV"], root, "rustc");
assert.equal(rust.status, 0);
assert.match(rust.text, /^rustc 1\.100\.0 /u);
const base = path.join(root, "base");
const head = path.join(root, "head");
const previous = path.join(root, "previous");
assert.equal(git(base, ["rev-parse", "HEAD"]), BASE);
assert.equal(git(head, ["rev-parse", "HEAD"]), HEAD);
assert.equal(git(previous, ["rev-parse", "HEAD"]), PREVIOUS);
assert.equal(git(base, ["status", "--porcelain", "--untracked-files=all"]), "");
assert.equal(git(head, ["status", "--porcelain", "--untracked-files=all"]), "");
assert.equal(git(previous, ["status", "--porcelain", "--untracked-files=all"]), "");
const baseBefore = sourceFiles(base);
const headBefore = sourceFiles(head);
const previousBefore = sourceFiles(previous);
save("base-source.json", {
  revision: BASE,
  tree: git(base, ["rev-parse", "HEAD^{tree}"]),
  files: baseBefore,
});
save("head-source.json", {
  revision: HEAD,
  tree: git(head, ["rev-parse", "HEAD^{tree}"]),
  files: headBefore,
});
save("previous-source.json", {
  revision: PREVIOUS,
  tree: git(previous, ["rev-parse", "HEAD^{tree}"]),
  files: previousBefore,
});
const frozen = fs.readFileSync(path.join(base, ORIGINAL));
assert.deepEqual(
  frozen,
  fs.readFileSync(path.join(head, ORIGINAL)),
  "Frozen original Rust source changed",
);
const bodies = frozen
  .toString("utf8")
  .match(/pub fn collect_vue_files\(root: &Path, out: &mut Vec<PathBuf>\) \{[\s\S]*?\n\}\n/gu);
assert.equal(bodies?.length, 1);
assert.equal(Buffer.byteLength(bodies[0]), 778);
fs.writeFileSync(path.join(out, "frozen-original.rs"), frozen, { flag: "wx" });
save("frozen-body.json", { bytes: 778, sha256: digest(bodies[0]), sourceSha256: digest(frozen) });
const test = fs.readFileSync(path.join(head, CONTROL));
const fixture = fs.readFileSync(path.join(head, FIXTURE));
for (const file of tests)
  assert(fs.existsSync(path.join(head, file)), `Missing selected control: ${file}`);
assert(
  !fs.existsSync(path.join(base, CONTROL)),
  "The counterexample must be new to the frozen base",
);
fs.writeFileSync(path.join(base, CONTROL), test, { flag: "wx" });
for (const directory of [base, previous]) {
  assert(
    !fs.existsSync(path.join(directory, FIXTURE)),
    "The shared test fixture must be a new overlay",
  );
  fs.writeFileSync(path.join(directory, FIXTURE), fixture, { flag: "wx" });
}
save("previous-test-before-overlay.json", {
  blob: git(previous, ["rev-parse", `HEAD:${CONTROL}`]),
  sha256: digest(fs.readFileSync(path.join(previous, CONTROL))),
});
fs.writeFileSync(path.join(previous, CONTROL), test);
fs.writeFileSync(path.join(out, "exact-counterexample.test.ts"), test, { flag: "wx" });
fs.writeFileSync(path.join(out, "exact-control-fixture.ts"), fixture, { flag: "wx" });
save("counterexample.json", {
  path: CONTROL,
  bytes: test.length,
  sha256: digest(test),
  blob: git(head, ["rev-parse", `HEAD:${CONTROL}`]),
  fixture: {
    path: FIXTURE,
    bytes: fixture.length,
    sha256: digest(fixture),
    blob: git(head, ["rev-parse", `HEAD:${FIXTURE}`]),
  },
  overlay:
    "Only this identical test and its shared authored fixture are backported; no owning source helper is changed",
});
const red = run(
  process.execPath,
  [
    "--test",
    "--test-reporter=spec",
    "--test-name-pattern",
    "a refused owned non-Vue regular leaf",
    CONTROL,
  ],
  base,
  "base-counterexample",
);
const baseEvidence = path.join(base, "target/ci-evidence/kernel-prefix");
const terminalPattern = "an already witnessed terminal ignored leaf";
const baseTerminal = run(
  process.execPath,
  ["--test", "--test-reporter=spec", "--test-name-pattern", terminalPattern, CONTROL],
  base,
  "base-terminal-preservation",
);
if (fs.existsSync(baseEvidence))
  fs.cpSync(baseEvidence, path.join(out, "base-first-observations"), { recursive: true });
assert.deepEqual(sourceFiles(base), baseBefore, "A frozen owning base source changed");
assert.equal(red.status, 1, "The unmodified base must reject the exact counterexample");
assert.match(red.text, /Committed kernel boundary paths changed/u);
assert(!red.text.includes("ERR_MODULE_NOT_FOUND"), "An import error is not a red semantic control");
assert.match(red.text, /\btests 1\b/u);
assert.equal(baseTerminal.status, 0, "The frozen base must preserve the unread terminal leaf");
assert.match(baseTerminal.text, /\bpass 1\b/u);
const previousRed = run(
  process.execPath,
  ["--test", "--test-reporter=spec", "--test-name-pattern", terminalPattern, CONTROL],
  previous,
  "previous-terminal-regression",
);
const previousEvidence = path.join(previous, "target/ci-evidence/kernel-prefix");
if (fs.existsSync(previousEvidence))
  fs.cpSync(previousEvidence, path.join(out, "previous-first-observations"), { recursive: true });
assert.deepEqual(sourceFiles(previous), previousBefore, "A previous owning source changed");
assert.equal(previousRed.status, 1, "The previous candidate must expose its extra-open regression");
assert.match(previousRed.text, /An ignored terminal leaf must remain unread/u);
assert.match(previousRed.text, /EACCES/u);
assert(
  !previousRed.text.includes("ERR_MODULE_NOT_FOUND"),
  "An import error is not a terminal regression",
);
const green = run(
  process.execPath,
  ["--test", "--test-reporter=spec", ...tests],
  head,
  "head-canonical-controls",
);
const headEvidence = path.join(head, "target/ci-evidence/kernel-prefix");
if (fs.existsSync(headEvidence))
  fs.cpSync(headEvidence, path.join(out, "head-first-observations"), { recursive: true });
assert.deepEqual(
  sourceFiles(head),
  headBefore,
  "A candidate owning source changed during execution",
);
assert.equal(green.status, 0, "Every candidate canonical control must execute successfully");
for (const marker of [/\btests 39\b/u, /\bpass 39\b/u, /\bfail 0\b/u, /\bskipped 0\b/u])
  assert.match(green.text, marker);
assert.equal(git(base, ["diff", "--name-only", "HEAD"]), "");
assert.equal(git(head, ["status", "--porcelain", "--untracked-files=all"]), "");
assert.equal(git(previous, ["diff", "--name-only", "HEAD"]), CONTROL);
for (const [side, directory, expectedOpens] of [
  ["base", baseEvidence, 0],
  ["previous", previousEvidence, 1],
  ["head", headEvidence, 0],
]) {
  const directories = fs.readdirSync(directory).filter((name) => name.startsWith("terminal-open-"));
  assert.equal(directories.length, 1, "Exactly one first terminal observation is required");
  const packet = JSON.parse(fs.readFileSync(path.join(directory, directories[0], "control.json")));
  assert.equal(packet.opened, expectedOpens, `${side}: ignored leaf open count changed`);
}
save("result.json", {
  baseRed: true,
  baseTerminalPreserved: true,
  previousTerminalRegression: true,
  headGreen: true,
  candidatePassed: 39,
  skipped: 0,
  originalRustBodyBytes: 778,
  sourceUnchanged: true,
  originalEventReproduced: false,
  realCorpusQualified: false,
});
console.log(
  "Earlier leaf: frozen base RED. Terminal preservation: base GREEN, previous RED. Candidate 39/39 GREEN; every first raw observation retained.",
);
