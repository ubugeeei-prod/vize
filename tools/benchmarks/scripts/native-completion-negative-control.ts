// One-off real-checker control. This never grants product qualification.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

const base = "d5db81f49cc1b31b32bd6194f65a97eccc23bcd0";
const gate = "85939071832da222f7a46d3c0852edda477159ab";
const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const output = path.join(process.env.RUNNER_TEMP!, "native-completion-negative");
mkdirSync(output, { recursive: true });
const protectedInputs = [
  "crates",
  "davinci",
  "npm",
  "tests",
  "Cargo.toml",
  "Cargo.lock",
  "package.json",
  "pnpm-workspace.yaml",
  "pnpm-lock.yaml",
  "rust-toolchain.toml",
  ".cargo",
];
assert.equal(git("diff", "--name-only", base, "HEAD", "--", ...protectedInputs), "");
assert.equal(git("status", "--porcelain=v1"), "", "control checkout must remain clean");
const files = [
  ".github/actions/test-native-lsp/action.yml",
  "tools/config/pkl/actions/test-native-lsp.pkl",
];
for (const name of [
  "prepare-rust-completion-runtime.sh",
  "require-rust-completion-regressions.sh",
]) {
  files.push(`.github/actions/test-native-lsp/scripts/${name}`);
  files.push(`tools/config/pkl/scripts/.github/actions/test-native-lsp/scripts/${name}.pkl`);
}
const gateFiles = files.map((file) => {
  const bytes = readFileSync(file);
  assert.deepEqual(bytes, execFileSync("git", ["show", `${gate}:${file}`]));
  return { file, sha256: hash(bytes) };
});
if (process.argv[2] === "snapshot") {
  writeFileSync(
    path.join(output, "source.json"),
    JSON.stringify(
      {
        source: git("rev-parse", "HEAD"),
        productAndTestsSource: base,
        gateSource: gate,
        protectedInputs,
        gateFiles,
        node: process.version,
        scope:
          "CI-only control of the exact unmodified bad product/test tree and corrected gate; no publication or performance credit",
      },
      null,
      2,
    ) + "\n",
  );
} else {
  assert.equal(process.argv[2], "verify");
  assert.equal(process.env.NEGATIVE_STEP_OUTCOME, "failure", "the real gate must fail");
  const provider = JSON.parse(
    readFileSync("target/nextest/full/native-runtime-provider.json", "utf8"),
  );
  assert.equal(provider.selection, "checkout-locked-platform-package");
  assert.equal(provider.sourceSha, git("rev-parse", "HEAD"));
  assert.equal(hash(readFileSync(provider.executable.path)), provider.executable.sha256);
  const logfile = path.join(
    process.env.RUNNER_TEMP!,
    "native-lsp/rust-completions/binding-origins.log",
  );
  const log = readFileSync(logfile, "utf8").replace(/\x1b\[[0-?]*[ -/]*[@-~]/gu, "");
  const rows = [...log.matchAll(/^test (\S+) \.\.\. (ok|FAILED|ignored)$/gmu)];
  const failures = rows
    .filter((row) => row[2] === "FAILED")
    .map((row) => row[1])
    .sort();
  const expected = [
    "ide::completion::component_member_visibility_tests::non_file_script_completion_preserves_authored_and_foreign_origins",
    "ide::completion::component_member_visibility_tests::script_completion_hides_owned_globals_and_preserves_authored_shadowing",
  ];
  assert.deepEqual(
    failures,
    expected,
    "setup failures or other failures do not reproduce the regression",
  );
  assert.match(log, /test result: FAILED\./u);
  assert.equal(
    rows.some((row) => row[2] === "ignored"),
    false,
  );
  const result = {
    source: git("rev-parse", "HEAD"),
    productAndTestsSource: base,
    gateSource: gate,
    failures,
    observedTests: rows.length,
    provider,
    gateFiles,
    logSha256: hash(readFileSync(logfile)),
    scope:
      "Two named real-checker regressions are detected; not source/product release qualification",
  };
  writeFileSync(path.join(output, "receipt.json"), JSON.stringify(result, null, 2) + "\n");
  console.log(JSON.stringify({ expectedNativeFailures: failures, observedTests: rows.length }));
}
