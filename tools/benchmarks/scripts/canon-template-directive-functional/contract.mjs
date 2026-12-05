import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

export const BASE = "efbb9f64224fcfedea5ad3d39dd02bed3af7af6d";
export const HEAD = "67c147e0f947c19bd7abac765aaf151aff889768";
export const BASE_TREE = "8cb3178983e4c3639b17ad016cba8ce3448635e7";
export const HEAD_TREE = "51cb582dd798f67095bd6ea621d414de25922d34";
export const INPUT_HASH = "b9af08d08351eeed74936b5eba63a227a15e0925e76ea54ac3bb047d48a381b4";
export const CAPTURE_HASH = "7e7d0c5909450530ed802a6b60979eece57a6ce47b091313c890ac5f07370bb3";
export const EXAMPLE = "canon_template_directive_packets";
export const OVERLAY = `crates/vize_canon/examples/${EXAMPLE}.rs`;
export const TRIPLE = "x86_64-unknown-linux-gnu";
const specs = new WeakSet(),
  builds = new WeakSet(),
  witnesses = new WeakMap();
export const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
export function keys(value, expected) {
  assert(value && typeof value === "object" && !Array.isArray(value));
  assert.deepEqual(Object.keys(value).sort(), expected.split(" ").sort());
}
export function physicalDirectory(directory) {
  assert(path.isAbsolute(directory));
  assert.equal(path.normalize(directory), directory);
  for (let current = directory; ; current = path.dirname(current)) {
    const stat = fs.lstatSync(current);
    assert(stat.isDirectory() && !stat.isSymbolicLink(), `changed physical directory: ${current}`);
    if (path.dirname(current) === current) break;
  }
  assert.equal(fs.realpathSync(directory), directory);
  return directory;
}
export function assertPhysicalFileDigest(file, expected) {
  assert(fs.lstatSync(file).isFile(), `expected physical regular file: ${file}`);
  assert.equal(sha(fs.readFileSync(file)), expected, `changed physical file: ${file}`);
}
export function assertOrdinaryCompilerEnvironment(env) {
  const denied = [
    "RUSTFLAGS",
    "CARGO_ENCODED_RUSTFLAGS",
    "RUSTC",
    "RUSTC_WRAPPER",
    "RUSTC_WORKSPACE_WRAPPER",
    "CARGO_BUILD_RUSTFLAGS",
    "CARGO_BUILD_RUSTC",
    "CARGO_BUILD_RUSTC_WRAPPER",
    "CARGO_BUILD_RUSTC_WORKSPACE_WRAPPER",
    "CARGO_TARGET_DIR",
    "CARGO_BUILD_TARGET",
    "CARGO_BUILD_TARGET_DIR",
    "CARGO_BUILD_BUILD_DIR",
    "CARGO_BUILD_INCREMENTAL",
  ];
  for (const name of denied) assert(!env[name], `unexpected compiler/configuration input ${name}`);
  for (const name of Object.keys(env)) {
    if (
      /^CARGO_PROFILE_/u.test(name) ||
      /^CARGO_TARGET_.+_(?:RUSTFLAGS|LINKER|RUNNER)$/u.test(name)
    )
      assert(!env[name], `unexpected compiler/profile/target configuration input ${name}`);
  }
  if (env.CARGO_INCREMENTAL)
    assert.equal(env.CARGO_INCREMENTAL, "0", "ordinary ci disables incremental compilation");
}
// Parse Cargo's displayed Unix argv without executing a shell. Quoted data
// stays one token; attached -C options cannot hide behind substring matching.
export function rustcArguments(command, rustcPath) {
  const match = /^\s*Running `([^\n]+)`\s*$/u.exec(command);
  assert(match, "one complete actual Cargo rustc command required");
  const text = match[1],
    tokens = [];
  let token = "",
    quote = null,
    started = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quote === "'") {
      if (char === "'") quote = null;
      else token += char;
    } else if (char === "\\") {
      assert(i + 1 < text.length, "incomplete Cargo argument escape");
      const next = text[++i];
      token += quote === '"' && !['"', "\\", "$", "`"].includes(next) ? `\\${next}` : next;
      started = true;
    } else if (quote === '"') {
      if (char === '"') quote = null;
      else token += char;
    } else if (char === "'" || char === '"') {
      quote = char;
      started = true;
    } else if (/\s/u.test(char)) {
      if (started) tokens.push(token);
      token = "";
      started = false;
    } else {
      token += char;
      started = true;
    }
  }
  assert.equal(quote, null, "unclosed Cargo argument quote");
  if (started) tokens.push(token);
  const at = tokens.indexOf(rustcPath);
  assert(
    at >= 0 && tokens.lastIndexOf(rustcPath) === at,
    "one actual pinned rustc executable token required",
  );
  assert(
    tokens.slice(0, at).every((value) => /^[A-Za-z_][A-Za-z0-9_]*=/u.test(value)),
    "unreviewed compiler wrapper/prefix",
  );
  return tokens.slice(at + 1);
}
export function assertOrdinaryRustcProfile(command, rustcPath) {
  const args = rustcArguments(command, rustcPath),
    options = new Map();
  assert(!args.includes("-O"), "-O contradicts ordinary ci opt-level=0");
  assert(!args.includes("-g"), "-g contradicts ordinary ci debuginfo=0");
  for (let i = 0; i < args.length; i++) {
    let option;
    if (args[i] === "-C" || args[i] === "--codegen") {
      option = args[++i];
      assert(option && !option.startsWith("-"), "missing rustc codegen argument");
    } else if (args[i].startsWith("-C")) option = args[i].slice(2);
    else if (args[i].startsWith("--codegen=")) option = args[i].slice("--codegen=".length);
    else continue;
    const equals = option.indexOf("=");
    const key = (equals < 0 ? option : option.slice(0, equals)).replaceAll("_", "-");
    const value = equals < 0 ? null : option.slice(equals + 1);
    assert(key.length > 0, "missing rustc codegen key");
    assert(
      !["lto", "target-cpu", "target-feature"].includes(key),
      `unreviewed ci codegen option ${key}`,
    );
    const previous = options.get(key) ?? [];
    options.set(key, [...previous, value]);
  }
  for (const [key, expected, required] of [
    ["opt-level", "0", false],
    ["debug-assertions", "on", false],
    ["codegen-units", "256", true],
    ["debuginfo", "0", false],
    ["overflow-checks", "on", false],
  ]) {
    const actual = options.get(key) ?? [];
    assert(actual.length <= 1, `duplicate actual rustc ${key} options`);
    if (required) assert.equal(actual.length, 1, `one actual rustc ${key} required`);
    if (actual.length)
      assert.equal(actual[0], expected, `actual rustc ${key} contradicts ordinary ci`);
  }
  return Object.fromEntries(
    ["opt-level", "debug-assertions", "codegen-units", "debuginfo", "overflow-checks"].map(
      (key) => [key, options.get(key) ?? []],
    ),
  );
}
function immutable(value) {
  if (value && typeof value === "object") {
    Object.values(value).forEach(immutable);
    Object.freeze(value);
  }
  return value;
}
export function loadSpec(directory) {
  const freeze = JSON.parse(fs.readFileSync(path.join(directory, "freeze.json")));
  assert.equal(freeze.schema, 1);
  assert.deepEqual(freeze.base, { sha: BASE, tree: BASE_TREE });
  assert.deepEqual(freeze.head, { sha: HEAD, tree: HEAD_TREE });
  for (const [name, digest] of Object.entries(freeze.files)) {
    assert(!path.isAbsolute(name) && !name.split("/").includes(".."));
    assertPhysicalFileDigest(path.join(directory, name), digest);
  }
  const inputBytes = fs.readFileSync(path.join(directory, "public-inputs.json"));
  assert.equal(sha(inputBytes), INPUT_HASH);
  assert.equal(sha(fs.readFileSync(path.join(directory, "capture.rs"))), CAPTURE_HASH);
  assert.equal(freeze.files["public-inputs.json"], INPUT_HASH);
  assert.equal(freeze.files["capture.rs"], CAPTURE_HASH);
  const input = JSON.parse(inputBytes);
  keys(input, "schema version scope cases");
  assert.equal(input.schema, "vize.canon.template-directive-public-inputs");
  assert.equal(input.version, 1);
  assert.equal(input.cases.length, 81);
  assert.equal(new Set(input.cases.map((row) => row.id)).size, 81);
  assert.equal(input.cases.filter((row) => row.originalTest !== null).length, 51);
  assert.equal(input.cases.filter((row) => row.originalTest === null).length, 30);
  const names = new Set(
    input.cases.filter((row) => row.originalTest).map((row) => row.originalTest),
  );
  assert.deepEqual([...names].sort(), [...freeze.originalTests.names].sort());
  assert.equal(freeze.originalTests.names.length, 13);
  assert.equal(freeze.newTests.names.length, 6);
  assert.equal(freeze.expectedCases, 81);
  assert.equal(freeze.packetProcesses, 4);
  assert.equal(freeze.publicPacketVectors, 324);
  assert.equal(freeze.profile, "ci");
  assert.equal(freeze.target, TRIPLE);
  assert.equal(freeze.example, EXAMPLE);
  assert.equal(freeze.overlay, OVERLAY);
  for (const row of input.cases) {
    keys(row, "id originalTest source templateBody finished reportUnused");
    assert.equal(row.reportUnused, true);
    assert.equal(typeof row.source, "string");
    assert.equal(typeof row.templateBody, "string");
    const bytes = Buffer.from(row.source);
    for (const item of row.finished) {
      keys(item, "start end code severity message payload");
      assert(Number.isSafeInteger(item.start) && Number.isSafeInteger(item.end));
      assert(item.start >= 0 && item.end >= item.start && item.end <= bytes.length);
      assert.equal(Buffer.from(bytes.subarray(0, item.start).toString()).length, item.start);
      assert.equal(
        Buffer.from(bytes.subarray(item.start, item.end).toString()).length,
        item.end - item.start,
      );
      assert.equal(item.severity, 1);
    }
  }
  const spec = immutable({ directory, freeze, input });
  specs.add(spec);
  return spec;
}
export function assertSpec(spec) {
  assert(specs.has(spec), "frozen input authority required");
}
export function parsePacketBytes(bytes) {
  assert(Buffer.isBuffer(bytes) && bytes.length > 0);
  const text = bytes.toString("utf8");
  assert.equal(
    text.trim(),
    text,
    "the reviewed writer emits one JSON value without framing whitespace",
  );
  return JSON.parse(text);
}
export function validatePacket(bytes, spec) {
  assertSpec(spec);
  const value = parsePacketBytes(bytes);
  keys(value, "schema version scope rows");
  assert.equal(value.schema, "vize.canon.template-directive-public-packets");
  assert.equal(value.version, 1);
  assert.equal(value.scope, spec.input.scope);
  assert.equal(value.rows.length, 81);
  for (const [index, row] of value.rows.entries()) {
    keys(row, "id originalInput publicDiagnosticPacket markupObservations");
    assert.equal(row.id, spec.input.cases[index].id);
    assert.deepEqual(row.originalInput, spec.input.cases[index]);
    assert(Array.isArray(row.publicDiagnosticPacket));
    for (const diagnostic of row.publicDiagnosticPacket) {
      keys(diagnostic, "start end code severity message origin");
      assert(Number.isSafeInteger(diagnostic.start) && Number.isSafeInteger(diagnostic.end));
      assert(diagnostic.start >= 0 && diagnostic.end >= diagnostic.start);
      assert(diagnostic.end <= Buffer.byteLength(row.originalInput.source));
      assert(diagnostic.code === null || Number.isSafeInteger(diagnostic.code));
      assert(diagnostic.severity === null || [1, 2, 3, 4].includes(diagnostic.severity));
      assert.equal(typeof diagnostic.message, "string");
      const origin = diagnostic.origin;
      if (origin.kind === "UnusedExpectation") keys(origin, "kind");
      else {
        keys(origin, "kind payload");
        assert(["Checker", "MissingVueImport", "GeneratedGiveUp"].includes(origin.kind));
      }
    }
    const markup = row.markupObservations;
    keys(markup, "scope legacy l1AuthoredDiagnostics l1Component");
    assert.equal(
      markup.scope,
      "isolated supplied templateBody; no SFC selection or native completion authority",
    );
    keys(markup.legacy, "fullErrors refusesWholeTemplate originalExactInterpolationSpans");
    keys(markup.l1AuthoredDiagnostics, "fullErrors hasReportedErrors rawInterpolationSpans");
    keys(markup.l1Component, "fullErrors unsupportedHeads hasReportedErrors rawInterpolationSpans");
    for (const [name, record] of Object.entries(markup)) {
      if (name === "scope") continue;
      assert.equal(typeof record.fullErrors, "string");
      assert.equal(
        typeof record[name === "legacy" ? "refusesWholeTemplate" : "hasReportedErrors"],
        "boolean",
      );
      if (name === "l1Component") assert.equal(typeof record.unsupportedHeads, "string");
      const spans =
        record[name === "legacy" ? "originalExactInterpolationSpans" : "rawInterpolationSpans"];
      assert(Array.isArray(spans));
      for (const span of spans) {
        keys(span, "start end rawTrimmed");
        assert(Number.isSafeInteger(span.start) && Number.isSafeInteger(span.end));
        assert(span.start >= 0 && span.end >= span.start);
        assert.equal(
          Buffer.from(row.originalInput.templateBody).subarray(span.start, span.end).toString(),
          span.rawTrimmed,
        );
      }
    }
  }
  return value;
}
export function validateElf(bytes) {
  assert(Buffer.isBuffer(bytes) && bytes.length >= 64);
  assert.deepEqual([...bytes.subarray(0, 4)], [127, 69, 76, 70]);
  assert.equal(bytes[4], 2);
  assert.equal(bytes[5], 1);
  assert.equal(bytes[6], 1);
  assert([2, 3].includes(bytes.readUInt16LE(16)));
  assert.equal(bytes.readUInt16LE(18), 62);
  assert.equal(bytes.readUInt32LE(20), 1);
  assert.equal(bytes.readUInt16LE(52), 64);
  const offset = Number(bytes.readBigUInt64LE(32)),
    size = bytes.readUInt16LE(54),
    count = bytes.readUInt16LE(56);
  assert(
    Number.isSafeInteger(offset) &&
      offset >= 64 &&
      size === 56 &&
      count > 0 &&
      offset + size * count <= bytes.length,
  );
  let executable = false;
  for (let index = 0; index < count; index++) {
    const at = offset + index * size;
    if (bytes.readUInt32LE(at) !== 1) continue;
    const from = Number(bytes.readBigUInt64LE(at + 8)),
      length = Number(bytes.readBigUInt64LE(at + 32)),
      memory = Number(bytes.readBigUInt64LE(at + 40));
    assert([from, length, memory].every((n) => Number.isSafeInteger(n) && n >= 0));
    assert(length <= memory && from + length <= bytes.length);
    executable ||= length > 0 && (bytes.readUInt32LE(at + 4) & 1) !== 0;
  }
  assert(executable);
  return { bytes: bytes.length, sha256: sha(bytes), bits: 64, machine: 62 };
}
export function validateBuild(spec, binding, rows, command, bytes) {
  assertSpec(spec);
  assert(["base", "head"].includes(binding.role));
  assert(["original-tests", "new-tests", "capture"].includes(binding.kind));
  assert(binding.kind !== "new-tests" || binding.role === "head");
  assert.equal(binding.source_sha, spec.freeze[binding.role].sha);
  assert.equal(binding.source_tree, spec.freeze[binding.role].tree);
  const expectedTarget =
    binding.kind === "capture"
      ? EXAMPLE
      : binding.kind === "new-tests"
        ? spec.freeze.newTests.target
        : "vize_canon";
  const artifacts = rows.filter(
    (row) =>
      row.reason === "compiler-artifact" && row.target?.name === expectedTarget && row.executable,
  );
  assert.equal(artifacts.length, 1);
  const artifact = artifacts[0];
  assert.equal(artifact.executable, binding.executable);
  assert.equal(artifact.fresh, false);
  assert.equal(artifact.manifest_path, `${binding.source_root}/crates/vize_canon/Cargo.toml`);
  assert(artifact.package_id.startsWith(`path+file://${binding.source_root}/crates/vize_canon#`));
  assert.equal(artifact.target.name, expectedTarget);
  assert.deepEqual([...artifact.features].sort(), ["default", "native"]);
  assert.equal(artifact.profile.opt_level, "0");
  assert.equal(artifact.profile.debuginfo, 0);
  assert.equal(artifact.profile.debug_assertions, true);
  assert.equal(artifact.profile.overflow_checks, true);
  assert.equal(artifact.profile.test, binding.kind !== "capture");
  assert(binding.executable.startsWith(`${binding.target_root}/${TRIPLE}/ci/`));
  if (binding.kind === "capture") {
    assert.deepEqual(artifact.target.kind, ["example"]);
    assert.deepEqual(artifact.target.crate_types, ["bin"]);
    assert.equal(artifact.target.src_path, `${binding.source_root}/${OVERLAY}`);
  } else if (binding.kind === "new-tests") {
    assert.deepEqual(artifact.target.kind, ["test"]);
    assert.equal(
      artifact.target.src_path,
      `${binding.source_root}/crates/vize_canon/tests/${expectedTarget}.rs`,
    );
  } else {
    assert.deepEqual(artifact.target.kind, ["lib"]);
    assert.equal(artifact.target.src_path, `${binding.source_root}/crates/vize_canon/src/lib.rs`);
  }
  const terminal = rows.filter((row) => row.reason === "build-finished");
  assert.equal(terminal.length, 1);
  assert.equal(terminal[0], rows.at(-1));
  assert.equal(terminal[0].success, true);
  assert(command.includes(binding.rustc_path));
  assert(command.includes(`--crate-name ${expectedTarget} `));
  assert(command.includes(`--target ${TRIPLE}`));
  const rustcProfile = assertOrdinaryRustcProfile(command, binding.rustc_path);
  assert(!/(?:^|\s)--cfg=/u.test(command));
  const features = [...command.matchAll(/--cfg\s+['"]?feature="([^"]+)"['"]?/gu)]
    .map((match) => match[1])
    .sort();
  assert.deepEqual(features, ["default", "native"]);
  const cfgCount = [...command.matchAll(/(?:^|\s)--cfg\s/gu)].length;
  assert.equal(cfgCount, 2, "only existing default/native cfg flags are admitted");
  const build = immutable({
    ...binding,
    ...validateElf(bytes),
    artifact,
    rustc_command: command,
    rustc_profile: rustcProfile,
  });
  builds.add(build);
  return build;
}
export function assertBuild(build) {
  assert(builds.has(build), "actual source/Cargo/rustc/ELF binding required");
}
export function assertRustControl(stdout, names, prefix = "") {
  assert.equal([...stdout.matchAll(/^running (\d+) tests?$/gmu)].length, 1);
  assert.equal(Number(/^running (\d+) tests?$/mu.exec(stdout)?.[1]), names.length);
  const actual = [...stdout.matchAll(/^test ([^\n]+) \.\.\. ok$/gmu)].map((match) => match[1]);
  assert.deepEqual(actual.sort(), names.map((name) => prefix + name).sort());
  const summaries = [
    ...stdout.matchAll(
      /^test result: ok\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; \d+ filtered out;/gmu,
    ),
  ];
  assert.equal(summaries.length, 1);
  assert.deepEqual(summaries[0].slice(1).map(Number), [names.length, 0, 0, 0]);
}
export function freezeOldWitness(spec, build, first, second) {
  assertSpec(spec);
  assertBuild(build);
  assert.equal(build.role, "base");
  assert.equal(build.kind, "capture");
  validatePacket(first, spec);
  validatePacket(second, spec);
  assert(first.equals(second), "complete old packets did not repeat byte-exactly");
  const witness = Object.freeze({
    source_sha: BASE,
    executable_sha256: build.sha256,
    packet_sha256: sha(first),
    bytes: first.length,
  });
  witnesses.set(witness, Buffer.from(first));
  return witness;
}
export function compareHeadPacket(spec, witness, build, bytes) {
  assertSpec(spec);
  assert(witnesses.has(witness), "only immutable old-process output can mint the expected packet");
  assertBuild(build);
  assert.equal(build.role, "head");
  assert.equal(build.kind, "capture");
  validatePacket(bytes, spec);
  assert(
    bytes.equals(witnesses.get(witness)),
    "complete head packet differs from the frozen old-only witness",
  );
  return { cases: 81, sha256: sha(bytes), bytes: bytes.length };
}
