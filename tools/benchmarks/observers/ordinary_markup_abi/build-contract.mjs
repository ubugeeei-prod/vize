import assert from "node:assert/strict";
import path from "node:path";
import { PIN, EXAMPLE, TARGETS, ROLES, ARCHES, MODES, integer, hash, buildArgs } from "./state.mjs";
const approved = new WeakSet();
export function parseCargo(raw) {
  assert.equal(typeof raw, "string");
  const lines = raw.trimEnd().split("\n");
  assert(lines.length > 0 && lines.every(Boolean));
  const records = lines.map((line) => JSON.parse(line));
  const end = records.filter((row) => row.reason === "build-finished");
  assert.equal(end.length, 1);
  assert.equal(end[0].success, true);
  assert.equal(records.at(-1), end[0]);
  return records;
}
export function validateElf(bytes, arch) {
  const target = TARGETS[arch];
  assert(target && Buffer.isBuffer(bytes));
  const bits = target.bits,
    header = bits === 64 ? 64 : 52;
  assert(bytes.length >= header);
  assert(bytes.subarray(0, 4).equals(Buffer.from([127, 69, 76, 70])));
  assert.equal(bytes[4], bits === 64 ? 2 : 1);
  assert.equal(bytes[5], 1);
  assert.equal(bytes[6], 1);
  assert([2, 3].includes(bytes.readUInt16LE(16)));
  assert.equal(bytes.readUInt16LE(18), target.machine);
  assert.equal(bytes.readUInt32LE(20), 1);
  const u64 = (at) => integer(Number(bytes.readBigUInt64LE(at)));
  const offset = bits === 64 ? u64(32) : bytes.readUInt32LE(28),
    size = bytes.readUInt16LE(bits === 64 ? 54 : 42),
    count = bytes.readUInt16LE(bits === 64 ? 56 : 44);
  assert.equal(bytes.readUInt16LE(bits === 64 ? 52 : 40), header);
  assert.equal(size, bits === 64 ? 56 : 32);
  assert(count > 0 && offset >= header && offset + size * count <= bytes.length);
  let executable = false;
  for (let i = 0; i < count; i++) {
    const at = offset + i * size;
    if (bytes.readUInt32LE(at) !== 1) continue;
    const from = bits === 64 ? u64(at + 8) : bytes.readUInt32LE(at + 4),
      length = bits === 64 ? u64(at + 32) : bytes.readUInt32LE(at + 16),
      memory = bits === 64 ? u64(at + 40) : bytes.readUInt32LE(at + 20),
      flags = bytes.readUInt32LE(at + (bits === 64 ? 4 : 24));
    assert(length <= memory && from + length <= bytes.length);
    executable ||= length > 0 && (flags & 1) !== 0;
  }
  assert(executable);
  return { bits, machine: target.machine, bytes: bytes.length, sha256: hash(bytes) };
}
function profile(row, test) {
  assert.equal(row.fresh, false);
  assert.equal(row.profile.opt_level, "3");
  assert.equal(row.profile.test, test);
  assert.equal(row.profile.debug_assertions, false);
  assert.equal(row.profile.overflow_checks, false);
  assert.equal(row.profile.debuginfo, 0);
}
function rustcLine(text, name, test) {
  const rows = text
    .split("\n")
    .filter(
      (line) =>
        line.includes("Running `") &&
        new RegExp(`--crate-name ${name}(?: |$)`, "u").test(line) &&
        /(?:\s)--test(?:\s|`)/u.test(line) === test,
    );
  assert.equal(rows.length, 1, `one actual rustc ${name}/${test}`);
  return rows[0];
}
function rustcOptions(line, variant) {
  assert.match(line, /1\.100\.0[^\s]*\/bin\/rustc/u);
  const opts = (name) =>
    [...line.matchAll(new RegExp(`(?:^|\\s)--${name}[ =]+["']?([^\\s"'\x60]+)`, "gu"))].map(
      (row) => row[1],
    );
  assert.deepEqual(opts("target"), [TARGETS[variant.arch].triple]);
  const cfg = opts("cfg");
  assert.deepEqual(
    cfg,
    variant.mode === "instrumented" ? ["ordinary_markup_abi_instrumented"] : [],
  );
  const codegen = [...line.matchAll(/(?:^|\s)-C\s*([a-z-]+)=([^\s`'"]+)/gu)];
  for (const [key, value] of [
    ["opt-level", "3"],
    ["codegen-units", "16"],
    ...(!variant.layout ? [["lto", "thin"]] : []),
  ])
    assert.deepEqual(
      codegen.filter((row) => row[1] === key).map((row) => row[2]),
      [value],
    );
  for (const [key, value] of [
    ["panic", "unwind"],
    ["debug-assertions", "no"],
    ["overflow-checks", "no"],
  ])
    for (const row of codegen.filter((row) => row[1] === key)) assert.equal(row[2], value);
  assert(!codegen.some((row) => ["target-cpu", "target-feature"].includes(row[1])));
  return line;
}
export function validateBuild(variant, records, stderr, binding, bytes) {
  assert(ROLES.includes(variant.role) && ARCHES.includes(variant.arch));
  assert.equal(typeof variant.layout, "boolean");
  assert(variant.layout ? variant.mode === "layout" : MODES.includes(variant.mode));
  assert.equal(variant.id, `${variant.role}-${variant.arch}-${variant.mode}`);
  const terminal = records.filter((row) => row.reason === "build-finished");
  assert.equal(terminal.length, 1);
  assert.equal(terminal[0].success, true);
  assert.equal(records.at(-1), terminal[0]);
  assert.equal(binding.sha, PIN[variant.role].sha);
  assert.equal(binding.tree, PIN[variant.role].tree);
  assert.equal(binding.id, variant.id);
  for (const key of ["source_root", "target_root", "executable", "runtime"])
    assert(path.isAbsolute(binding[key]) && path.normalize(binding[key]) === binding[key]);
  assert(
    binding.executable.startsWith(`${binding.target_root}/${TARGETS[variant.arch].triple}/ci-opt/`),
  );
  assert.notEqual(binding.runtime, binding.executable);
  const candidates = records.filter(
    (row) =>
      row.reason === "compiler-artifact" &&
      row.target?.name === (variant.layout ? "vize_patina" : EXAMPLE) &&
      row.executable,
  );
  assert.equal(candidates.length, 1);
  const owning = candidates[0];
  assert.equal(owning.executable, binding.executable);
  assert.equal(owning.manifest_path, `${binding.source_root}/crates/vize_patina/Cargo.toml`);
  assert(owning.package_id.startsWith(`path+file://${binding.source_root}/crates/vize_patina#`));
  assert.deepEqual(owning.target.kind, [variant.layout ? "lib" : "example"]);
  assert.deepEqual(owning.target.crate_types, [variant.layout ? "lib" : "bin"]);
  assert.equal(
    owning.target.src_path,
    `${binding.source_root}/crates/vize_patina/${variant.layout ? "src/lib.rs" : `examples/${EXAMPLE}/main.rs`}`,
  );
  assert.deepEqual(owning.features, []);
  profile(owning, variant.layout);
  const dependency = records.filter(
    (row) => row.reason === "compiler-artifact" && row.target?.name === "smallvec",
  );
  assert.equal(dependency.length, 1);
  const smallvec = dependency[0];
  assert.equal(smallvec.package_id, PIN.smallvec.package_id);
  assert.deepEqual(smallvec.target.kind, ["lib"]);
  assert.deepEqual(smallvec.target.crate_types, ["lib"]);
  assert.deepEqual(smallvec.features, PIN.smallvec.features[variant.role]);
  assert(smallvec.target.src_path.endsWith("/smallvec-1.16.3/src/lib.rs"));
  profile(smallvec, false);
  const line = rustcOptions(
    rustcLine(stderr, variant.layout ? "vize_patina" : EXAMPLE, variant.layout),
    variant,
  );
  const lib = records.filter(
    (row) =>
      row.reason === "compiler-artifact" && row.target?.name === "vize_patina" && !row.profile.test,
  );
  if (!variant.layout) {
    assert.equal(lib.length, 1);
    assert.equal(lib[0].package_id, owning.package_id);
    assert.equal(lib[0].manifest_path, owning.manifest_path);
    assert.equal(lib[0].target.src_path, `${binding.source_root}/crates/vize_patina/src/lib.rs`);
    assert.deepEqual(lib[0].target.kind, ["lib"]);
    assert.deepEqual(lib[0].target.crate_types, ["lib"]);
    assert.deepEqual(lib[0].features, []);
    profile(lib[0], false);
    const actual = rustcLine(stderr, "vize_patina", false);
    assert(!actual.includes("ordinary_markup_abi_instrumented"), "example-only instrumentation");
  }
  const elf = validateElf(bytes, variant.arch);
  assert.equal(elf.sha256, binding.elf_sha256);
  const result = Object.freeze({
    ...variant,
    ...binding,
    bits: elf.bits,
    elf,
    owning,
    smallvec,
    rustc: line,
    argv: buildArgs(variant),
  });
  approved.add(result);
  return result;
}
export function requireBuild(value) {
  assert(approved.has(value), "validated immutable Cargo/runtime ELF binding required");
  return value;
}
export function requireBuildSet(rows, expected) {
  assert.equal(rows.length, expected.length);
  const targets = new Set(),
    images = new Set();
  for (const [index, want] of expected.entries()) {
    const row = requireBuild(rows[index]);
    assert.equal(row.id, want.id);
    assert.equal(row.role, want.role);
    assert.equal(row.arch, want.arch);
    assert.equal(row.mode, want.mode);
    for (const [set, value] of [
      [targets, row.target_root],
      [images, row.runtime],
    ]) {
      assert(!set.has(value));
      set.add(value);
    }
  }
}
