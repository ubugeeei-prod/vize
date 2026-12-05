import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  keys,
  physicalDirectory,
  assertPhysicalFileDigest,
  assertOrdinaryCompilerEnvironment,
  rustcArguments,
  validateElf,
  assertRustControl,
  sha,
} from "./reused-contract.mjs";
export {
  keys,
  physicalDirectory,
  assertPhysicalFileDigest,
  assertOrdinaryCompilerEnvironment,
  validateElf,
  assertRustControl,
  sha,
};

export const BASE = "efbb9f64224fcfedea5ad3d39dd02bed3af7af6d";
export const HEAD = "305c4b0101347637d83225f3c914e083d55e4c52";
export const BASE_TREE = "8cb3178983e4c3639b17ad016cba8ce3448635e7";
export const HEAD_TREE = "ab574f197e12641d1d55c618228e0631fb76ec65";
export const INPUT_SHA = "b9af08d08351eeed74936b5eba63a227a15e0925e76ea54ac3bb047d48a381b4";
export const OLD_PACKET_SHA = "8776eec9ef1a641f13fbcf83331393175c37c8f04cae49d799a6305b98459848";
export const EXAMPLE = "canon_assembly_cost";
export const OVERLAY = `crates/vize_canon/examples/${EXAMPLE}.rs`;
export const HARNESS = "tools/benchmarks/crates/davinci_harness/src/lib.rs";
export const TRIPLE = "x86_64-unknown-linux-gnu";
export const GUARDS = ["vue", "script-guard-disabled"];
export const THERMAL = ["cold", "warm"];
export const PAIRS = 31;
export const REPS = 3;
const specs = new WeakSet(),
  builds = new WeakSet(),
  witnesses = new WeakMap();
function immutable(value) {
  if (value && typeof value === "object") {
    for (const item of Object.values(value)) immutable(item);
    Object.freeze(value);
  }
  return value;
}
function integer(value, minimum = 0) {
  assert(Number.isSafeInteger(value) && value >= minimum);
}
export function loadSpec(directory) {
  physicalDirectory(directory);
  const freeze = JSON.parse(fs.readFileSync(path.join(directory, "freeze.json")));
  assert.equal(freeze.schema, 1);
  const actualFiles = fs.readdirSync(directory, { withFileTypes: true });
  assert(
    actualFiles.every((entry) => entry.isFile()),
    "only explicit physical package files allowed",
  );
  assert.deepEqual(
    actualFiles
      .map((entry) => entry.name)
      .filter((name) => name !== "freeze.json")
      .sort(),
    Object.keys(freeze.files).sort(),
  );
  for (const [name, entry] of Object.entries(freeze.files)) {
    assert.equal(path.basename(name), name);
    assertPhysicalFileDigest(path.join(directory, name), entry.sha256);
    assert.equal(fs.statSync(path.join(directory, name)).size, entry.bytes);
  }
  const inputBytes = fs.readFileSync(path.join(directory, "reused-public-inputs.json"));
  const originalBytes = fs.readFileSync(
    path.join(directory, "immutable-original-public-packets.json"),
  );
  assert.equal(sha(inputBytes), INPUT_SHA);
  assert.equal(sha(originalBytes), OLD_PACKET_SHA);
  const input = JSON.parse(inputBytes),
    original = JSON.parse(originalBytes);
  const canonicalFreeze = JSON.parse(
    fs.readFileSync(path.join(directory, "canonical-freeze.json")),
  );
  assert.equal(canonicalFreeze.base.sha, BASE);
  assert.equal(canonicalFreeze.base.tree, BASE_TREE);
  assert.equal(canonicalFreeze.head.sha, HEAD);
  assert.equal(canonicalFreeze.head.tree, HEAD_TREE);
  assert.equal(input.schema, "vize.canon.template-directive-public-inputs");
  assert.equal(input.version, 1);
  assert.equal(input.cases.length, 81);
  assert.equal(new Set(input.cases.map((c) => c.id)).size, 81);
  assert.equal(original.rows.length, 81);
  assert.deepEqual(
    original.rows.map((r) => r.originalInput),
    input.cases,
  );
  const conditions = input.cases.flatMap((entry, index) =>
    GUARDS.flatMap((guard) => THERMAL.map((thermal) => ({ index, id: entry.id, guard, thermal }))),
  );
  assert.equal(conditions.length, 324);
  assert.equal(conditions.length * PAIRS * 2, 20088);
  assert.equal(conditions.length * 2 * REPS * 2, 3888);
  const spec = immutable({ directory, freeze, input, original, canonicalFreeze, conditions });
  specs.add(spec);
  return spec;
}
export function assertSpec(spec) {
  assert(specs.has(spec), "registered immutable source/input spec required");
}

export function optimizedProfile(command, rustcPath) {
  const args = rustcArguments(command, rustcPath),
    codegen = new Map();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    assert(!["-O", "-g"].includes(arg), "profile aliases cannot add an override");
    let value;
    if (arg === "-C" || arg === "--codegen") value = args[++i];
    else if (arg.startsWith("-C") && arg.length > 2) value = arg.slice(2);
    else if (arg.startsWith("--codegen=")) value = arg.slice(10);
    else continue;
    assert.equal(typeof value, "string");
    const at = value.indexOf("="),
      name = (at < 0 ? value : value.slice(0, at)).replaceAll("_", "-");
    const setting = at < 0 ? null : value.slice(at + 1);
    if (!codegen.has(name)) codegen.set(name, []);
    codegen.get(name).push(setting);
  }
  for (const [name, setting] of [
    ["opt-level", "3"],
    ["lto", "thin"],
    ["codegen-units", "16"],
  ])
    assert.deepEqual(codegen.get(name), [setting], `sole actual ${name} required`);
  for (const name of ["debug-assertions", "overflow-checks"])
    if (codegen.has(name)) {
      assert.equal(codegen.get(name).length, 1);
      assert(["off", "no", "false", "0"].includes(codegen.get(name)[0]));
    }
  if (codegen.has("debuginfo")) assert.deepEqual(codegen.get("debuginfo"), ["0"]);
  if (codegen.has("panic")) assert.deepEqual(codegen.get("panic"), ["unwind"]);
  assert(!codegen.has("target-cpu") && !codegen.has("target-feature"));
  assert(!codegen.has("profile-generate") && !codegen.has("profile-use"));
  return { args, codegen: Object.fromEntries(codegen) };
}

export function validateBuild(spec, binding, rows, command, bytes) {
  assertSpec(spec);
  assert(["base", "head"].includes(binding.role));
  assert(["normal", "instrumented"].includes(binding.flavor));
  assert.equal(binding.id, `${binding.role}-${binding.flavor}`);
  assert.equal(binding.source_sha, binding.role === "base" ? BASE : HEAD);
  assert.equal(binding.source_tree, binding.role === "base" ? BASE_TREE : HEAD_TREE);
  for (const name of ["source_root", "target_root", "executable", "retained", "rustc_path"])
    assert(path.isAbsolute(binding[name]) && path.normalize(binding[name]) === binding[name]);
  assert(binding.executable.startsWith(`${binding.target_root}/${TRIPLE}/ci-opt/`));
  const terminal = rows.filter((r) => r.reason === "build-finished");
  assert.equal(terminal.length, 1);
  assert.equal(rows.at(-1), terminal[0]);
  assert.equal(terminal[0].success, true);
  const selected = rows.filter(
    (r) => r.reason === "compiler-artifact" && r.target?.name === EXAMPLE && r.executable,
  );
  assert.equal(selected.length, 1);
  const artifact = selected[0];
  assert.equal(artifact.executable, binding.executable);
  assert.equal(artifact.manifest_path, `${binding.source_root}/crates/vize_canon/Cargo.toml`);
  assert(artifact.package_id.startsWith(`path+file://${binding.source_root}/crates/vize_canon#`));
  assert.equal(artifact.target.src_path, `${binding.source_root}/${OVERLAY}`);
  assert.deepEqual(artifact.target.kind, ["example"]);
  assert.deepEqual(artifact.target.crate_types, ["bin"]);
  assert.deepEqual([...artifact.features].sort(), ["default", "native"]);
  assert.equal(artifact.fresh, false);
  assert.deepEqual(artifact.profile, {
    opt_level: "3",
    debuginfo: 0,
    debug_assertions: false,
    overflow_checks: false,
    test: false,
  });
  assert.match(binding.rustc_path, /\/1\.100\.0[^/]*\/bin\/rustc$/u);
  const profile = optimizedProfile(command, binding.rustc_path),
    args = profile.args;
  const values = (flag) =>
    args.flatMap((arg, index) =>
      arg === flag
        ? [args[index + 1]]
        : arg.startsWith(flag + "=")
          ? [arg.slice(flag.length + 1)]
          : [],
    );
  assert.deepEqual(values("--crate-name"), [EXAMPLE]);
  assert.deepEqual(values("--target"), [TRIPLE]);
  const cfg = values("--cfg");
  assert.deepEqual(cfg.filter((s) => s.startsWith("feature=")).sort(), [
    'feature="default"',
    'feature="native"',
  ]);
  assert.deepEqual(
    cfg.filter((s) => !s.startsWith("feature=")),
    binding.flavor === "instrumented" ? ["canon_assembly_instrumented"] : [],
  );
  const harness = rows.filter(
    (r) => r.reason === "compiler-artifact" && r.target?.name === "davinci_harness",
  );
  assert.equal(harness.length, 1);
  assert.deepEqual(
    [...harness[0].features].sort(),
    binding.flavor === "instrumented" ? ["instruction-counts"] : [],
  );
  const approved = immutable({
    ...binding,
    ...validateElf(bytes),
    artifact,
    rustc_command: command,
    rustc_profile: profile.codegen,
  });
  builds.add(approved);
  return approved;
}
export function assertBuild(build) {
  assert(builds.has(build), "actual source/Cargo/ELF build required");
}
export function validateBuildSet(variants) {
  assert.equal(variants.length, 4);
  assert.deepEqual(
    variants.map((b) => b.id),
    ["base-normal", "head-normal", "base-instrumented", "head-instrumented"],
  );
  for (const build of variants) assertBuild(build);
  assert.equal(new Set(variants.map((b) => b.target_root)).size, 4);
  assert.equal(new Set(variants.map((b) => b.executable)).size, 4);
  for (const role of ["base", "head"]) {
    const own = variants.filter((b) => b.role === role);
    assert.equal(own[0].source_root, own[1].source_root);
  }
  assert.notEqual(variants[0].source_root, variants[1].source_root);
}

export function validateDiagnostics(value, original) {
  assert(Array.isArray(value));
  for (const diagnostic of value) {
    keys(diagnostic, "start end code severity message origin");
    integer(diagnostic.start);
    integer(diagnostic.end, diagnostic.start);
    assert(diagnostic.end <= Buffer.byteLength(original.source));
    assert(
      diagnostic.code === null ||
        (Number.isSafeInteger(diagnostic.code) &&
          diagnostic.code >= 0 &&
          diagnostic.code <= 0xffffffff),
    );
    assert(diagnostic.severity === null || [1, 2, 3, 4].includes(diagnostic.severity));
    assert.equal(typeof diagnostic.message, "string");
    if (diagnostic.origin.kind === "UnusedExpectation") keys(diagnostic.origin, "kind");
    else {
      keys(diagnostic.origin, "kind payload");
      assert(["Checker", "MissingVueImport", "GeneratedGiveUp"].includes(diagnostic.origin.kind));
    }
  }
}
export function validateCapture(spec, guard, bytes) {
  assertSpec(spec);
  assert(GUARDS.includes(guard));
  const text = bytes.toString("utf8");
  assert.equal(text.trim() + "\n", text, "one JSON value and exactly one newline required");
  assert(Buffer.from(text).equals(bytes), "valid unchanged UTF-8 required");
  const value = JSON.parse(text);
  keys(value, "schema version guard rows");
  assert.equal(value.schema, "vize.canon.assembly-cost-public-capture");
  assert.equal(value.version, 1);
  assert.equal(value.guard, guard);
  assert.equal(value.rows.length, 81);
  for (const [index, row] of value.rows.entries()) {
    keys(row, "id originalInput publicDiagnosticPacket");
    assert.equal(row.id, spec.input.cases[index].id);
    assert.deepEqual(row.originalInput, spec.input.cases[index]);
    validateDiagnostics(row.publicDiagnosticPacket, row.originalInput);
    if (guard === "vue")
      assert.deepEqual(
        row.publicDiagnosticPacket,
        spec.original.rows[index].publicDiagnosticPacket,
      );
  }
  return value;
}
export function freezeGuardWitness(spec, build, guard, first, second) {
  assertBuild(build);
  assert.equal(build.role, "base");
  assert.equal(build.flavor, "normal");
  const value = validateCapture(spec, guard, first);
  validateCapture(spec, guard, second);
  assert(first.equals(second), "two authenticated old-only captures must be byte-exact");
  const document = immutable({ sourceSha: BASE, inputSha256: INPUT_SHA, guard, rows: value.rows });
  const bytes = Buffer.from(JSON.stringify(document) + "\n");
  const token = Object.freeze({ guard, sha256: sha(bytes) });
  witnesses.set(token, { document, bytes });
  return token;
}
export function witnessBytes(witness) {
  assert(witnesses.has(witness));
  return Buffer.from(witnesses.get(witness).bytes);
}
export function compareCapture(spec, build, witness, bytes) {
  assertBuild(build);
  assert(witnesses.has(witness));
  const expected = witnesses.get(witness).document;
  const value = validateCapture(spec, expected.guard, bytes);
  assert.deepEqual(
    value.rows,
    expected.rows,
    "every original input/complete public diagnostic field and order must match old-only witness",
  );
  return { rows: 81, sha256: sha(bytes) };
}
export function validateObservation(spec, build, witness, condition, mode, bytes) {
  assertSpec(spec);
  assertBuild(build);
  assert(witnesses.has(witness));
  const text = bytes.toString("utf8");
  assert.equal(text.trim() + "\n", text);
  assert(Buffer.from(text).equals(bytes));
  const value = JSON.parse(text),
    expected = witnesses.get(witness).document;
  keys(
    value,
    "schema version index id guard mode warm warmups apiCallsInWindow allocator elapsedNs allocation originalInput publicDiagnosticPacket",
  );
  assert.equal(value.schema, "vize.canon.assembly-cost-observation");
  assert.equal(value.version, 1);
  assert.equal(value.index, condition.index);
  assert.equal(value.id, condition.id);
  assert.equal(value.guard, condition.guard);
  assert.equal(value.guard, expected.guard);
  assert.equal(value.mode, mode);
  assert.equal(value.warm, condition.thermal === "warm");
  assert.equal(value.warmups, value.warm ? 16 : 0);
  assert.equal(value.apiCallsInWindow, 1);
  assert.deepEqual(value.originalInput, spec.input.cases[condition.index]);
  validateDiagnostics(value.publicDiagnosticPacket, value.originalInput);
  assert.deepEqual(
    value.publicDiagnosticPacket,
    expected.rows[condition.index].publicDiagnosticPacket,
  );
  if (mode === "time") {
    assert.equal(build.flavor, "normal");
    assert.equal(value.allocator, "mimalloc");
    integer(value.elapsedNs, 1);
    assert.equal(value.allocation, null);
  } else {
    assert(["alloc", "ir"].includes(mode));
    assert.equal(build.flavor, "instrumented");
    assert.equal(value.allocator, "counting-mimalloc");
    assert.equal(value.elapsedNs, null);
    if (mode === "alloc") {
      keys(value.allocation, "calls peakBytesOverStart liveBytesChange");
      integer(value.allocation.calls);
      integer(value.allocation.peakBytesOverStart);
      assert(Number.isSafeInteger(value.allocation.liveBytesChange));
      assert(value.allocation.liveBytesChange <= value.allocation.peakBytesOverStart);
    } else assert.equal(value.allocation, null);
  }
  return value;
}

export function verifySchedule(records, spec, mode) {
  assertSpec(spec);
  assert(["time", "alloc", "ir"].includes(mode));
  const repetitions = mode === "time" ? PAIRS : REPS;
  assert.equal(records.length, spec.conditions.length * repetitions);
  let at = 0,
    previous = 0;
  for (const [index, condition] of spec.conditions.entries())
    for (let repetition = 0; repetition < repetitions; repetition++) {
      const row = records[at++];
      assert.equal(row.condition_index, index);
      assert.equal(row.repetition, repetition);
      assert.deepEqual(row.condition, condition);
      assert.equal(row.mode, mode);
      assert.equal(row.first, repetition % 2 ? "head" : "base");
      for (const role of [row.first, row.first === "base" ? "head" : "base"]) {
        assert.equal(row[role].role, role);
        integer(row[role].command_id, 1);
        assert(row[role].command_id > previous);
        previous = row[role].command_id;
      }
    }
}
