import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const root = fs.realpathSync(process.cwd());
const source = "0899ed2ab710465eb7f035c5064fdadeedb5f0cf";
const prHead = "230355d6f54399a11271711908c898a28768f5bf";
const self = "tests/tooling/support/instance-globals-current-observation.mjs";
const output = path.resolve(process.env.GLOBALS_CAPTURE_DIR);
fs.mkdirSync(output, { recursive: true });
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const save = (name, value) =>
  fs.writeFileSync(path.join(output, name), `${JSON.stringify(value, null, 2)}\n`);
const image = (filename) => {
  const real = fs.realpathSync(filename);
  const bytes = fs.readFileSync(real);
  return { path: filename, realPath: real, bytes: bytes.length, sha256: sha(bytes) };
};

if (process.argv.includes("--verify-source")) {
  const changed = git("diff", "--name-only", source, "HEAD").split("\n").filter(Boolean).sort();
  assert.deepEqual(changed, [".github/workflows/06-native-smoke.yml", self].sort());
  const files = [
    "tests/tooling/content-mapper-instance-globals-10617.test.ts",
    "tests/tooling/support/content-mapper-instance-globals-packets-10617.ts",
    "tests/fixtures/typechecker/undeclared-instance-globals-10617/authority.json",
    "tests/fixtures/typechecker/undeclared-instance-globals-10617/source-packets-current-463bb1ce6fa9.json",
    "tests/fixtures/typechecker/undeclared-instance-globals-10617/source-packets-current-463bb1ce6fa9-provenance.json",
  ].map((file) => {
    const expected = execFileSync("git", ["show", `${source}:${file}`], {
      cwd: root,
      maxBuffer: 8 * 1024 * 1024,
    });
    const actual = fs.readFileSync(path.join(root, file));
    assert.deepEqual(actual, expected, file);
    return { file, bytes: actual.length, sha256: sha(actual) };
  });
  save("source-binding.json", {
    source,
    prHead,
    originalCheckedOutMerge: source,
    observer: git("rev-parse", "HEAD"),
    changed,
    files,
    semanticProductSourceChanges: false,
  });
  console.log(JSON.stringify({ source, prHead, observerPaths: changed, verifiedFiles: files.length }));
  process.exit(0);
}

const binary = fs.realpathSync(process.env.VIZE_TEST_BIN);
const receipt = JSON.parse(fs.readFileSync(`${binary}.differential-build.json`, "utf8"));
assert.equal(receipt.sourceRevision, git("rev-parse", "HEAD"));
assert.equal(receipt.recipe, "cargo build --profile ci -p vize");
assert.equal(receipt.binarySha256, image(binary).sha256);
const target = "tests/tooling/content-mapper-instance-globals-10617.test.ts";
const result = spawnSync(process.execPath, ["--test", "--test-concurrency=1", target], {
  cwd: root,
  env: { ...process.env, LANG: "C", LC_ALL: "C" },
  encoding: "utf8",
  maxBuffer: 32 * 1024 * 1024,
});
fs.writeFileSync(path.join(output, "original-consumer.tap.txt"), result.stdout ?? "");
fs.writeFileSync(path.join(output, "original-consumer.stderr.txt"), result.stderr ?? "");
save("process.json", {
  command: process.execPath,
  argv: ["--test", "--test-concurrency=1", target],
  cwd: root,
  status: result.status,
  signal: result.signal,
  error: result.error?.message ?? null,
  binary: image(binary),
  receipt,
  source,
  prHead,
  observer: git("rev-parse", "HEAD"),
});
assert.equal(result.error, undefined);
assert.equal(result.signal, null);
assert.equal(result.status, 0, "all original assertions must pass");
const qualificationPath = path.join(root, "target/differential/instance-globals-10617/qualification.json");
const qualification = JSON.parse(fs.readFileSync(qualificationPath, "utf8"));
assert.equal(qualification.status, "qualified");
assert.equal(qualification.fullPacketQualification, true);
assert.equal(qualification.hostMatrixRequired, false);
assert.equal(qualification.hostMatrixQualification, false);
assert.equal(qualification.outcomes.length, 398);
assert.ok(qualification.outcomes.every((row) => row.outcome === "pass"));
save("qualified-source-summary.json", {
  source,
  prHead,
  observer: git("rev-parse", "HEAD"),
  binary: image(binary),
  receipt,
  completePacketChecks: qualification.outcomes.filter((row) => row.id.startsWith("whole-packet/")).length,
  passed: qualification.outcomes.length,
  failed: 0,
  originalConsumer: target,
  originalAssertionsUnchanged: true,
  packetQualificationCredit: true,
  pinnedSourceHostCredit: false,
  cm04Credit: false,
  publicPackageAcceptanceCredit: false,
});
console.log(JSON.stringify({ source, prHead, originalConsumer: target, passed: 398, failed: 0 }));
