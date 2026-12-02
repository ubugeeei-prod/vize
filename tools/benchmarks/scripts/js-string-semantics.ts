/** Source-pinned neutral-string correctness; this driver makes no performance claim. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cargoArtifacts, copyExecutable, executableArtifact, sha256 } from "./patina-profile-support.ts";

const BASE = "609a688ae09c01a52a3c2ffa22c2acef742691d1";
const HEAD = "bbffe7c9de6f5deabb3448bc53f8495a98d7c0b1";
const ALLOWED = [
  "davinci/vize_l0/src/js_string.rs",
  "davinci/vize_l0/src/js_string/tests.rs",
  "davinci/vize_l0/tests/expression_guard_right_associative.rs",
  "davinci/vize_l1_to_l2/src/framework/vue/jsx.rs",
  "davinci/vize_l1_to_l2/src/framework/vue/jsx/quoted.rs",
  "davinci/vize_l1_to_l2/src/framework/vue/jsx/quoted/entities.rs",
  "davinci/vize_l1_to_l2/src/framework/vue/jsx/quoted/tests.rs",
  "davinci/vize_l1_to_l2/src/framework/vue/jsx/string_literal.rs",
  "davinci/vize_l1_to_l2/src/framework/vue/jsx/string_literal/tests.rs",
  "docs/davinci/plan/storage-inventory.tsv",
] as const;
const ADVERSARIAL = [0xd800, 0xd800, 0xdc00, 0xdc00, 0xfffd, 0x0044, 0x0038, 0x0030, 0x0030];
interface RuntimeVector { id: string; units: number[]; literal: string }
interface RuntimeReceipt { vectors: number; codeUnits: number; rows: { id: string; units: number; literalSha256: string }[] }
interface TreeEntry { mode: string; type: string; blob: string; path: string }
interface CommandReceipt { label: string; argv: string[]; cwd: string; status: number | null; signal: string | null; error: string | null; stdoutSha256: string; stderrSha256: string; stdoutBytes: number; stderrBytes: number }
interface CapturedCommand { stdout: Uint8Array; stderr: Uint8Array; status: number | null; signal: string | null; error: string | null }
interface Focus { label: string; package: string; binary: string; filter: string; count: number; source: string }
const FOCUSED: Focus[] = [
  { label: "l0-js-string", package: "vize_l0", binary: "vize_l0", filter: "js_string::tests::", count: 5, source: "davinci/vize_l0/src/js_string/tests.rs" },
  { label: "jsx-quoted", package: "vize_l1_to_l2", binary: "vize_l1_to_l2", filter: "framework::vue::jsx::quoted::tests::", count: 7, source: "davinci/vize_l1_to_l2/src/framework/vue/jsx/quoted/tests.rs" },
  { label: "ordinary-js-literal", package: "vize_l1_to_l2", binary: "vize_l1_to_l2", filter: "framework::vue::jsx::string_literal::tests::", count: 7, source: "davinci/vize_l1_to_l2/src/framework/vue/jsx/string_literal/tests.rs" },
  { label: "l0-expression-guard", package: "vize_l0", binary: "expression_guard_right_associative", filter: "", count: 4, source: "davinci/vize_l0/tests/expression_guard_right_associative.rs" },
];
function object(value: unknown): Record<string, unknown> { assert(value !== null && typeof value === "object" && !Array.isArray(value)); return value as Record<string, unknown>; }
function text(value: unknown): string { assert(typeof value === "string"); return value; }
function decode(bytes: Uint8Array): string { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); }
function readText(path: string): string { return decode(readFileSync(path)); }
function parse(text: string): unknown { const result: unknown = JSON.parse(text); return result; }
function writeJson(path: string, value: unknown): void { writeFileSync(path, JSON.stringify(value, null, 2)); }
function required(name: string): string { const value = process.env[name]; assert(value, `missing ${name}`); return value; }

export function decodeCapturedCommand(captured: CapturedCommand, retain: (raw: CapturedCommand) => void): { stdout: string; stderr: string } {
  retain(captured);
  return { stdout: decode(captured.stdout), stderr: decode(captured.stderr) };
}

export function validateRuntimeVectors(value: unknown): RuntimeReceipt {
  assert(Array.isArray(value) && value.length === 2, "expected exactly two Rust runtime vectors");
  const vectors: RuntimeVector[] = value.map((raw: unknown) => {
    const row = object(raw);
    assert(Array.isArray(row.units));
    const units: number[] = row.units.map((unit: unknown) => { assert(typeof unit === "number" && Number.isInteger(unit) && unit >= 0 && unit <= 0xffff); return unit; });
    return { id: text(row.id), units, literal: text(row.literal) };
  });
  const all = vectors[0], adjacent = vectors[1];
  assert(all && adjacent);
  assert.equal(all.id, "all-code-units");
  assert.equal(all.units.length, 65_536);
  for (let index = 0; index <= 0xffff; index++) assert.equal(all.units[index], index, `expected all-unit sequence ${index}`);
  assert.equal(adjacent.id, "adjacent-surrogates");
  assert.deepEqual(adjacent.units, ADVERSARIAL);
  let codeUnits = 0;
  for (const vector of vectors) {
    const actual: unknown = JSON.parse(vector.literal);
    assert(typeof actual === "string", "emitted literal must evaluate to a string");
    assert.equal(actual.length, vector.units.length, `${vector.id}: code-unit length drift`);
    for (let index = 0; index < actual.length; index++) assert.equal(actual.charCodeAt(index), vector.units[index], `${vector.id}: code unit ${index}`);
    codeUnits += actual.length;
  }
  assert.equal(codeUnits, 65_545);
  return { vectors: vectors.length, codeUnits, rows: vectors.map((row) => ({ id: row.id, units: row.units.length, literalSha256: sha256(row.literal) })) };
}

function protocolControls(retainedDirectory?: string): { positive: RuntimeReceipt; rejected: string[]; malformedCommand: Record<string, unknown> } {
  const all = Array.from({ length: 65_536 }, (_, index) => index);
  const row = (id: string, units: number[]): RuntimeVector => ({ id, units, literal: JSON.stringify(units.map((unit) => String.fromCharCode(unit)).join("")) });
  const positive = [row("all-code-units", all), row("adjacent-surrogates", [...ADVERSARIAL])];
  const rejected: string[] = [];
  const reject = (label: string, input: unknown): void => { assert.throws(() => validateRuntimeVectors(input), label); rejected.push(label); };
  const first = positive[0], second = positive[1];
  assert(first && second);
  reject("truncated-packet", [first]);
  reject("truncated-literal", [{ ...first, literal: first.literal.slice(0, -1) }, second]);
  reject("corrupted-literal", [first, { ...second, literal: row(second.id, ADVERSARIAL.map((unit, index) => index === 0 ? 0xfffd : unit)).literal }]);
  reject("truncated-unit-vector", [{ ...first, units: all.slice(1) }, second]);
  reject("corrupted-expected-unit", [first, { ...second, units: ADVERSARIAL.map((unit, index) => index === 0 ? 0xfffd : unit) }]);
  reject("out-of-range-unit", [first, { ...second, units: [...ADVERSARIAL.slice(0, -1), 65_536] }]);
  const controlsDirectory = retainedDirectory ?? mkdtempSync(join(tmpdir(), "vize-js-string-raw-control-"));
  mkdirSync(controlsDirectory, { recursive: true });
  try {
    const child = spawnSync(process.execPath, ["-e", 'process.stdout.write(Uint8Array.from([255])); process.stderr.write("raw stderr\\n"); process.exitCode = 17;']);
    let retained: Record<string, unknown> | undefined;
    assert.throws(() => decodeCapturedCommand({
      stdout: child.stdout ?? Buffer.alloc(0), stderr: child.stderr ?? Buffer.alloc(0),
      status: child.status, signal: child.signal, error: child.error?.message ?? null,
    }, (raw) => {
      writeFileSync(join(controlsDirectory, "malformed.stdout.bin"), raw.stdout);
      writeFileSync(join(controlsDirectory, "malformed.stderr.bin"), raw.stderr);
      retained = {
        status: raw.status, signal: raw.signal, error: raw.error,
        stdoutSha256: sha256(raw.stdout), stderrSha256: sha256(raw.stderr),
        stdoutBytes: raw.stdout.byteLength, stderrBytes: raw.stderr.byteLength,
      };
      writeJson(join(controlsDirectory, "malformed-command.json"), retained);
    }), TypeError, "malformed output must fail only after its raw evidence is retained");
    assert(retained);
    assert.deepEqual(readFileSync(join(controlsDirectory, "malformed.stdout.bin")), Buffer.from([255]));
    assert.deepEqual(readFileSync(join(controlsDirectory, "malformed.stderr.bin")), Buffer.from("raw stderr\n"));
    assert.deepEqual(parse(readText(join(controlsDirectory, "malformed-command.json"))), retained);
    assert.equal(retained.status, 17); assert.equal(retained.signal, null); assert.equal(retained.error, null);
    return { positive: validateRuntimeVectors(positive), rejected, malformedCommand: retained };
  } finally {
    if (retainedDirectory === undefined) rmSync(controlsDirectory, { recursive: true });
  }
}

function treeEntries(output: string): TreeEntry[] {
  return output.split("\0").filter(Boolean).map((line) => {
    const match = /^([0-7]+) (blob|commit) ([0-9a-f]{40})\t([\s\S]+)$/.exec(line);
    assert(match);
    const [, mode, type, blob, path] = match;
    assert(mode && type && blob && path);
    return { mode, type, blob, path };
  });
}
function isLock(path: string): boolean { return /^(Cargo\.lock|pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|npm-shrinkwrap\.json)$/.test(basename(path)); }

async function main(): Promise<void> {
  if (process.argv.includes("--protocol-controls")) { console.log(JSON.stringify(protocolControls(), null, 2)); return; }
  const preflightOnly = process.argv.includes("--preflight-only");
  const root = resolve(required("GITHUB_WORKSPACE"));
  const source = join(root, "head");
  const out = join(root, "js-string-semantics");
  mkdirSync(out, { recursive: true });
  const receiptPath = join(out, preflightOnly ? "preflight-receipt.json" : "receipt.json");
  const commands: CommandReceipt[] = [];
  const failures: { name: string; message: string; stack: string | null }[] = [];
  const receipt: Record<string, unknown> = {
    schema: "vize.js-string-semantics.v1", driver: required("GITHUB_SHA"), node: process.version,
    base: BASE, head: HEAD, phase: preflightOnly ? "preflight" : "correctness", outcome: "running", commands, failures,
  };
  const save = (): void => writeJson(receiptPath, receipt);
  function command(label: string, argv: string[], cwd = source, env: NodeJS.ProcessEnv = process.env, retain = true): string {
    const executable = argv[0]; assert(executable);
    const child = spawnSync(executable, argv.slice(1), { cwd, env, maxBuffer: 256 * 1024 * 1024 });
    const { stdout, stderr } = decodeCapturedCommand({
      stdout: child.stdout ?? Buffer.alloc(0), stderr: child.stderr ?? Buffer.alloc(0),
      status: child.status, signal: child.signal, error: child.error?.message ?? null,
    }, (raw) => {
      writeFileSync(join(out, `${label}.stdout.bin`), raw.stdout);
      writeFileSync(join(out, `${label}.stderr.bin`), raw.stderr);
      commands.push({ label, argv, cwd, status: raw.status, signal: raw.signal, error: raw.error,
        stdoutSha256: sha256(raw.stdout), stderrSha256: sha256(raw.stderr), stdoutBytes: raw.stdout.byteLength, stderrBytes: raw.stderr.byteLength });
      save();
    });
    if (retain) { writeFileSync(join(out, `${label}.stdout.txt`), stdout); writeFileSync(join(out, `${label}.stderr.txt`), stderr); }
    save();
    assert.equal(child.status, 0, `${label}: ${child.error?.message ?? ""}\n${stdout.slice(-8000)}${stderr.slice(-8000)}`);
    return stdout;
  }
  const git = (label: string, args: string[], retain = false): string => command(label, ["git", ...args], source, process.env, retain);
  try {
    assert.equal(process.version, "v24.14.0");
    receipt.driverFiles = [
      "tools/benchmarks/scripts/js-string-semantics.ts", "tools/benchmarks/scripts/patina-profile-support.ts",
      "tools/benchmarks/scripts/patina-qualification-tsconfig.json", ".github/workflows/js-string-semantics.yml",
      ".github/workflows/patina-entity-correctness.yml",
      ".github/actions/qualify-patina-observers/action.yml",
    ].map((path) => ({ path, sha256: sha256(readFileSync(join(root, path))) }));
    assert.equal(git("head-revision", ["rev-parse", "HEAD"]).trim(), HEAD);
    assert.equal(git("clean-head", ["status", "--porcelain", "--untracked-files=all"]), "", "source checkout must be clean");
    git("base-ancestor", ["merge-base", "--is-ancestor", BASE, HEAD]);
    const baseTree = git("base-tree-id", ["rev-parse", `${BASE}^{tree}`]).trim();
    const headTree = git("head-tree-id", ["rev-parse", `${HEAD}^{tree}`]).trim();
    const before = treeEntries(git("base-tree", ["ls-tree", "-r", "-z", BASE]));
    const after = treeEntries(git("head-tree", ["ls-tree", "-r", "-z", HEAD]));
    const locksBefore = before.filter((entry) => isLock(entry.path)), locksAfter = after.filter((entry) => isLock(entry.path));
    const manifestsBefore = before.filter((entry) => basename(entry.path) === "Cargo.toml"), manifestsAfter = after.filter((entry) => basename(entry.path) === "Cargo.toml");
    assert.equal(locksBefore.length, 48); assert.equal(locksAfter.length, 48);
    assert.equal(manifestsBefore.length, 77); assert.equal(manifestsAfter.length, 77);
    assert.deepEqual(locksBefore, locksAfter, "lock blobs changed");
    assert.deepEqual(manifestsBefore, manifestsAfter, "Cargo manifest blobs changed");
    writeJson(join(out, "unchanged-locks.json"), locksAfter);
    writeJson(join(out, "unchanged-cargo-manifests.json"), manifestsAfter);
    const changed = git("changed-paths", ["diff", "--no-renames", "--name-only", "-z", BASE, HEAD]).split("\0").filter(Boolean).sort();
    assert.deepEqual(changed, [...ALLOWED].sort(), "product diff escaped the ten reviewed paths");
    writeFileSync(join(out, "product.patch"), git("product-diff", ["diff", "--binary", "--no-renames", BASE, HEAD, "--", ...ALLOWED]));
    const blobs = new Map(after.map((entry) => [entry.path, entry]));
    const baseBlobs = new Map(before.map((entry) => [entry.path, entry]));
    const sourceFiles = ALLOWED.map((path) => {
      const entry = blobs.get(path); assert(entry && entry.type === "blob");
      return { path, baseBlob: baseBlobs.get(path)?.blob ?? null, headBlob: entry.blob, sha256: sha256(readFileSync(join(source, path))) };
    });
    receipt.preflight = { baseTree, headTree, changed, lockCount: 48, cargoManifestCount: 77, sourceFiles };
    const names = new Map<string, string[]>();
    for (const focus of FOCUSED) {
      const sourceText = readText(join(source, focus.source));
      const found = [...sourceText.matchAll(/#\[test\]\s*fn\s+([A-Za-z_][A-Za-z_0-9]*)\s*\(/g)].map((match) => { const name = match[1]; assert(name); return focus.filter + name; }).sort();
      assert.equal(found.length, focus.count, `${focus.label}: source test inventory drift`);
      assert(!sourceText.includes("#[ignore"), `${focus.label}: ignored source test`);
      names.set(focus.label, found);
    }
    receipt.focusedSourceTests = Object.fromEntries(names);
    const controls = protocolControls(join(out, "raw-protocol-control"));
    receipt.protocolControls = controls;
    writeJson(join(out, "protocol-controls.json"), controls);
    save();
    if (preflightOnly) { receipt.outcome = "passed"; return; }
    receipt.rustc = command("rustc", ["rustc", "-Vv"]);
    assert(text(receipt.rustc).startsWith("rustc 1.100.0 "));
    const target = join(required("RUNNER_TEMP"), "js-string-semantics-target");
    assert(!existsSync(target), "Cargo target directory must be absent before the first build");
    receipt.targetWasAbsentBeforeBuild = true;
    save();
    const env = { ...process.env, CARGO_TARGET_DIR: target, CARGO_INCREMENTAL: "0", CARGO_BUILD_JOBS: "2" };
    receipt.buildEnvironment = { target, jobs: 2, incremental: 0, rustflags: process.env.RUSTFLAGS ?? null, encodedRustflags: process.env.CARGO_ENCODED_RUSTFLAGS ?? null, rustcWrapper: process.env.RUSTC_WRAPPER ?? null };
    const binaries = new Map<string, string>();
    const builds: unknown[] = []; receipt.builds = builds;
    mkdirSync(join(out, "binaries"), { recursive: true });
    for (const [packageName, target, selection] of [
      ["vize_l0", "vize_l0", ["--lib"]],
      ["vize_l1_to_l2", "vize_l1_to_l2", ["--lib"]],
      ["vize_l0", "expression_guard_right_associative", ["--test", "expression_guard_right_associative"]],
    ] as const) {
      const argv = ["cargo", "test", "--locked", "--profile", "ci-opt", "-p", packageName, ...selection, "--no-run", "--message-format=json-render-diagnostics"];
      const stdout = command(`${target}-build`, argv, source, env);
      writeFileSync(join(out, `${target}-build.stdout.jsonl`), stdout);
      const artifact = executableArtifact(cargoArtifacts(stdout), target);
      assert.equal(artifact.profile.test, true); assert.equal(artifact.profile.debug_assertions, false); assert.equal(artifact.profile.opt_level, "3");
      const binary = join(out, "binaries", target);
      copyExecutable(artifact.executable, binary);
      binaries.set(target, binary);
      builds.push({ package: packageName, target, argv, artifact, retainedBinary: binary, executableSha256: sha256(readFileSync(binary)) });
      save();
    }
    const vectorsPath = join(out, "rust-generated-code-units.json");
    const focusedResults: unknown[] = []; receipt.focusedResults = focusedResults;
    for (const focus of FOCUSED) {
      const binary = binaries.get(focus.binary); assert(binary);
      const listed = command(`${focus.label}-list`, [binary, focus.filter, "--list"], source, env).split(/\r?\n/).filter((line) => line.endsWith(": test")).map((line) => line.slice(0, -": test".length)).sort();
      assert.deepEqual(listed, names.get(focus.label), `${focus.label}: binary/source test inventory drift`);
      const stdout = command(`${focus.label}-tests`, [binary, focus.filter, "--nocapture", "--test-threads=1"], source, { ...env, VIZE_JS_STRING_OUTPUT: vectorsPath });
      const summary = /test result: ok\. ([0-9]+) passed; ([0-9]+) failed; ([0-9]+) ignored;/.exec(stdout);
      assert(summary); assert.equal(Number(summary[1]), focus.count); assert.equal(Number(summary[2]), 0); assert.equal(Number(summary[3]), 0);
      const executed = [...stdout.matchAll(/^test ([^\n]+) \.\.\. ok$/gm)].map((match) => { const name = match[1]; assert(name); return name; }).sort();
      assert.deepEqual(executed, listed, `${focus.label}: exact executed test list drift`);
      focusedResults.push({ ...focus, executed }); save();
    }
    const runtime = validateRuntimeVectors(parse(readText(vectorsPath)));
    receipt.rustGeneratedRuntime = { ...runtime, packetSha256: sha256(readFileSync(vectorsPath)) };
    writeJson(join(out, "runtime-oracle.json"), receipt.rustGeneratedRuntime); save();
    command("clippy", ["cargo", "clippy", "--locked", "--profile", "ci-opt", "-p", "vize_l0", "-p", "vize_l1_to_l2", "--lib", "--tests", "--", "-D", "warnings"], source, env);
    assert.equal(git("clean-head-after-checks", ["status", "--porcelain", "--untracked-files=all"]), "");
    receipt.outcome = "passed";
  } catch (error: unknown) {
    const failure = { name: error instanceof Error ? error.name : typeof error, message: error instanceof Error ? error.message : String(error), stack: error instanceof Error ? error.stack ?? null : null };
    failures.push(failure); receipt.outcome = "failed"; writeJson(join(out, "failure.json"), failure); throw error;
  } finally { save(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
