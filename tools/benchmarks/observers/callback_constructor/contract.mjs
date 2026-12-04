import assert from "node:assert/strict";
import path from "node:path";
import { createHash } from "node:crypto";
import { validateSmallvecArtifact } from "./dependency-contract.mjs";
import { SOURCE_BASE, EXAMPLE, OVERLAY, PAIRS, MEMORY_PAIRS, OPERATIONS, ARCHES, MODES, ROLES, TARGETS, FROZEN_OVERLAY, catalog, corrected, keys, integer, validateRaw } from "./catalog.mjs";
import { assertCapture, validateCapture as captureArtifacts, validateCapturePair, validateSummary } from "./capture-contract.mjs";
export * from "./catalog.mjs";
export { validateCapturePair } from "./capture-contract.mjs";

const BASE_TREE = "758a0cbd41dbd82a67a58f3e24507a928c757430";
const builds = new WeakSet();
const declaredPlans = new Map(catalog().map((plan) => [plan.case.id, plan]));
function declaredPlan(plan) { assert.deepEqual(plan, declaredPlans.get(plan?.case?.id), "case must match frozen24-case declaration"); }
const hex = (value, length) => assert.match(value, new RegExp(`^[a-f0-9]{${length}}$`, "u"));
function absolute(value) { assert.equal(typeof value, "string"); assert(path.posix.isAbsolute(value)); assert.equal(path.posix.normalize(value), value); assert(!value.endsWith("/")); }
export function variantIds() { return ROLES.flatMap((role) => ARCHES.flatMap((arch) => MODES.map((mode) => `${role}-${arch}-${mode}`))); }
export function validateElf(buffer, arch) {
  assert(Buffer.isBuffer(buffer)); const target = TARGETS[arch]; assert(target);
  const bits = target.bits; const header = bits === 64 ? 64 : 52;
  assert(buffer.length >= header); assert.deepEqual([...buffer.subarray(0, 4)], [127, 69, 76, 70]);
  assert.equal(buffer[4], bits === 64 ? 2 : 1); assert.equal(buffer[5], 1); assert.equal(buffer[6], 1);
  assert([2, 3].includes(buffer.readUInt16LE(16))); assert.equal(buffer.readUInt16LE(18), target.machine); assert.equal(buffer.readUInt32LE(20), 1);
  const u64 = (at) => integer(Number(buffer.readBigUInt64LE(at)));
  const phoff = bits === 64 ? u64(32) : buffer.readUInt32LE(28);
  const ehsize = buffer.readUInt16LE(bits === 64 ? 52 : 40);
  const phsize = buffer.readUInt16LE(bits === 64 ? 54 : 42); const phnum = buffer.readUInt16LE(bits === 64 ? 56 : 44);
  assert.equal(ehsize, header); assert.equal(phsize, bits === 64 ? 56 : 32); assert(phnum > 0);
  assert(phoff >= header && phoff + phsize * phnum <= buffer.length);
  let executable = false;
  for (let index = 0; index < phnum; index++) {
    const at = phoff + index * phsize;
    if (buffer.readUInt32LE(at) !== 1) continue;
    const offset = bits === 64 ? u64(at + 8) : buffer.readUInt32LE(at + 4);
    const filesz = bits === 64 ? u64(at + 32) : buffer.readUInt32LE(at + 16);
    const memsz = bits === 64 ? u64(at + 40) : buffer.readUInt32LE(at + 20);
    const flags = buffer.readUInt32LE(at + (bits === 64 ? 4 : 24));
    assert(filesz <= memsz && offset + filesz <= buffer.length);
    executable ||= filesz > 0 && (flags & 1) !== 0;
  }
  assert(executable, "actual executable PT_LOAD required");
  return { bits, machine: target.machine, bytes: buffer.length, sha256: createHash("sha256").update(buffer).digest("hex") };
}
export function validateOverlay(files) {
  keys(files, Object.keys(FROZEN_OVERLAY).join(" "));
  for (const [name, expected] of Object.entries(FROZEN_OVERLAY)) {
    assert(Buffer.isBuffer(files[name]));
    assert.equal(createHash("sha256").update(files[name]).digest("hex"), expected, `frozen overlay changed: ${name}`);
  }
}
export function validateBuild(binding, records, rustc, elf, reviewedHead, overlay) {
  validateOverlay(overlay);
  keys(reviewedHead, "sha tree"); hex(reviewedHead.sha, 40); hex(reviewedHead.tree, 40); assert.notEqual(reviewedHead.sha, SOURCE_BASE);
  keys(binding, "id role arch mode sha tree source_root target_root executable elf_sha256");
  assert(ROLES.includes(binding.role) && ARCHES.includes(binding.arch) && MODES.includes(binding.mode));
  assert.equal(binding.id, `${binding.role}-${binding.arch}-${binding.mode}`);
  assert.equal(binding.sha, binding.role === "base" ? SOURCE_BASE : reviewedHead.sha);
  assert.equal(binding.tree, binding.role === "base" ? BASE_TREE : reviewedHead.tree);
  for (const name of ["source_root", "target_root", "executable"]) absolute(binding[name]);
  const triple = TARGETS[binding.arch].triple;
  assert(binding.executable.startsWith(`${binding.target_root}/${triple}/ci-opt/`));
  const terminals = records.filter((record) => record.reason === "build-finished");
  assert.equal(terminals.length, 1); assert.equal(terminals[0].success, true); assert.equal(records.at(-1), terminals[0]);
  const artifacts = records.filter((record) => record.reason === "compiler-artifact" && record.target?.name === EXAMPLE && record.executable);
  assert.equal(artifacts.length, 1); const artifact = artifacts[0];
  assert.equal(artifact.fresh, false); assert.equal(artifact.executable, binding.executable);
  assert.equal(artifact.manifest_path, `${binding.source_root}/crates/vize_patina/Cargo.toml`);
  assert.equal(artifact.target.src_path, `${binding.source_root}/${OVERLAY}`);
  assert(artifact.package_id.startsWith(`path+file://${binding.source_root}/crates/vize_patina#`));
  assert.deepEqual(artifact.target.kind, ["example"]); assert.deepEqual(artifact.target.crate_types, ["bin"]); assert.deepEqual(artifact.features, []);
  assert.equal(artifact.profile.opt_level, "3"); assert.equal(artifact.profile.test, false);
  assert.equal(artifact.profile.debug_assertions, false); assert.equal(artifact.profile.overflow_checks, false); assert.equal(artifact.profile.debuginfo, 0);
  assert.equal(typeof rustc, "string"); assert.match(rustc, /1\.100\.0[^\s]*\/bin\/rustc/u);
  const optionValues = (name) => [...rustc.matchAll(new RegExp(`(?:^|\\s)--${name}[ =]+[\"']?([^\\s\"'\x60]+)`, "gu"))].map((match) => match[1]);
  assert.deepEqual(optionValues("crate-name"), [EXAMPLE]);
  assert.deepEqual(optionValues("target"), [triple]);
  assert.deepEqual(optionValues("cfg"), binding.mode === "instrumented" ? ["callback_constructor_instrumented"] : []);
  const codegen = [...rustc.matchAll(/(?:^|\s)-C\s*([a-z-]+)=([^\s`'"]+)/gu)];
  for (const [name, expected] of [["opt-level", "3"], ["lto", "thin"], ["codegen-units", "16"]]) assert.deepEqual(codegen.filter((m) => m[1] === name).map((m) => m[2]), [expected]);
  for (const [name, expected] of [["panic", "unwind"], ["debug-assertions", "no"], ["overflow-checks", "no"]]) for (const m of codegen.filter((m) => m[1] === name)) assert.equal(m[2], expected);
  assert(!codegen.some((m) => ["target-cpu", "target-feature"].includes(m[1])));
  assert.equal(/(?:^|\s)--cfg[ =]+['"]?callback_constructor_instrumented(?:['"]?\s|$)/u.test(rustc), binding.mode === "instrumented");
  assert(!/(?:^|\s)--cfg[ =]+['"]?feature=/u.test(rustc));
  const identity = validateElf(elf, binding.arch); assert.equal(identity.sha256, binding.elf_sha256);
  const smallvec = validateSmallvecArtifact(records, binding);
  const result = Object.freeze({ ...binding, bits: identity.bits, smallvec }); builds.add(result); return result;
}
export function assertRuntimeIdentity(variant, runtimePath, runtimeBytes, retainedBytes) {
  assert(builds.has(variant), "immutable successful Cargo/ELF receipt required");
  assert.equal(runtimePath, variant.executable, "eight independent targets execute the original Cargo path");
  for (const bytes of [runtimeBytes, retainedBytes]) {
    const identity = validateElf(bytes, variant.arch);
    assert.equal(identity.sha256, variant.elf_sha256, "runtime/retained ELF substituted after successful build");
  }
  return { executable: runtimePath, sha256: variant.elf_sha256, bits: variant.bits, role: variant.role, arch: variant.arch, mode: variant.mode };
}
export function validateBindings(variants) {
  assert.equal(variants.length, 8); assert.deepEqual(variants.map((v) => v.id), variantIds());
  const targets = new Set(), executables = new Set();
  for (const variant of variants) {
    assert(builds.has(variant), "actual Cargo+ELF binding required");
    assert(!targets.has(variant.target_root)); targets.add(variant.target_root);
    assert(!executables.has(variant.executable)); executables.add(variant.executable);
    for (const same of variants.filter((v) => v.role === variant.role)) for (const name of ["sha", "tree", "source_root"]) assert.equal(same[name], variant[name]);
  }
  assert.notEqual(variants[0].source_root, variants[4].source_root);
}
export function validateCatalogs(rows, variants) {
  validateBindings(variants); assert.equal(rows.length, variants.length);
  for (const [index, variant] of variants.entries()) validateCases(envelope(rows[index], variant), variant);
}
export function validateCases(raw, variant) {
  assert(builds.has(variant)); const value = validateRaw(raw);
  keys(value, "schema observer command pointer_bits cases");
  assert.equal(value.schema, 1); assert.equal(value.observer, "callback-constructor"); assert.equal(value.command, "list"); assert.equal(value.pointer_bits, variant.bits);
  assert.deepEqual(value.cases, catalog()); return value.cases;
}
function common(value, command, variant, plan, capture, operation) {
  assert(builds.has(variant)); declaredPlan(plan); assertCapture(capture, variant, plan);
  assert(OPERATIONS.includes(operation));
  assert.equal(value.schema, 1); assert.equal(value.observer, "callback-constructor"); assert.equal(value.command, command);
  assert.equal(value.case_id, plan.case.id); assert.equal(value.operation, operation); assert.equal(value.pointer_bits, variant.bits);
  assert.equal(value.instrumented, variant.mode === "instrumented"); assert.equal(value.allocator, value.instrumented ? "counting-system" : "system");
  assert.deepEqual(value.plan, plan); assert.equal(value.capture_status, capture.witness.status); assert.equal(value.capture_parity, capture.witness.parity);
  const comparable = operation === "construct" || !corrected(plan);
  assert.equal(value.comparable, comparable); assert.equal(value.comparability, comparable ? "same-work" : "non-comparable-functional-correction");
  integer(value.actual_markup_rules_bytes, 1); // ABI evidence stays observed, never substituted for measured frames.
}
const COMMON = "schema observer command case_id operation pointer_bits allocator instrumented plan capture_status capture_parity comparable comparability actual_markup_rules_bytes";
function counter(value, instrumented) {
  integer(value.elapsed_ns, 1);
  if (instrumented) {
    integer(value.calls); integer(value.peak_bytes_over_start); assert(Number.isSafeInteger(value.live_bytes_change));
    assert(value.live_bytes_change <= value.peak_bytes_over_start);
  } else for (const key of ["calls", "peak_bytes_over_start", "live_bytes_change"]) assert.equal(value[key], null, "normal host must not fabricate counters");
}
export function validateObservation(raw, variant, plan, capture, operation) {
  const value = validateRaw(raw); keys(value, `${COMMON} cold warm`); common(value, "observe", variant, plan, capture, operation);
  const count = operation === "construct" ? plan.case.construct_iterations : plan.case.callback_iterations;
  keys(value.cold, `elapsed_ns calls peak_bytes_over_start live_bytes_change${operation === "callbacks" ? " summary" : ""}`);
  keys(value.warm, `iterations elapsed_ns calls peak_bytes_over_start live_bytes_change${operation === "callbacks" ? " summary" : ""}`);
  assert.equal(value.warm.iterations, count); counter(value.cold, value.instrumented); counter(value.warm, value.instrumented);
  if (operation === "callbacks") {
    validateSummary(value.cold.summary); validateSummary(value.warm.summary);
    assert.deepEqual(value.cold.summary, capture.witness.observed);
    assert.deepEqual(value.warm.summary, { count: capture.witness.observed.count * count, checksum: Math.imul(capture.witness.observed.checksum, count) >>> 0 });
  }
  return value;
}
export function parsePeakRss(text) {
  assert(!/Command terminated by signal|Command exited with non-zero status/u.test(text));
  const exits = [...text.matchAll(/^\s*Exit status: (\d+)\s*$/gmu)]; const rss = [...text.matchAll(/^\s*Maximum resident set size \(kbytes\): (\d+)\s*$/gmu)];
  assert.equal(exits.length, 1); assert.equal(exits[0][1], "0"); assert.equal(rss.length, 1); return integer(integer(Number(rss[0][1]), 1) * 1024, 1);
}
export function validateMemory(raw, timeText, variant, plan, capture, operation) {
  assert.equal(variant.mode, "normal"); const value = validateRaw(raw); keys(value, `${COMMON} iterations summary`); common(value, "memory", variant, plan, capture, operation);
  assert.equal(value.iterations, 16); validateSummary(value.summary);
  assert.deepEqual(value.summary, operation === "construct" ? { count: 0, checksum: 0 } : { count: capture.witness.observed.count * 16, checksum: Math.imul(capture.witness.observed.checksum, 16) >>> 0 });
  return { value, peak_rss_bytes: parsePeakRss(timeText) };
}
function envelope(value, variant) {
  keys(value, "variant_id source_sha raw"); assert.equal(value.variant_id, variant.id); assert.equal(value.source_sha, variant.sha); return value.raw;
}
function stratum(variants, captures, role, arch, mode, plan) {
  const variant = variants.find((v) => v.id === `${role}-${arch}-${mode}`); assert(variant);
  const capture = captures.get(`${variant.id}/${plan.case.id}`); assertCapture(capture, variant, plan); return { variant, capture };
}
export function assertCompletePairs(rows, variants, captures, kind = "timing") {
  assert(["timing", "memory"].includes(kind)); validateBindings(variants); const plans = catalog(), pairs = kind === "timing" ? PAIRS : MEMORY_PAIRS;
  assert.equal(rows.length, ARCHES.length * OPERATIONS.length * plans.length * pairs);
  let index = 0;
  for (const arch of ARCHES) for (const operation of OPERATIONS) for (const plan of plans) for (let pair = 0; pair < pairs; pair++) {
    const row = rows[index++]; keys(row, "arch operation case_id pair first base head");
    assert.equal(row.arch, arch); assert.equal(row.operation, operation); assert.equal(row.case_id, plan.case.id); assert.equal(row.pair, pair); assert.equal(row.first, pair % 2 ? "head" : "base");
    const linked = {};
    for (const role of ROLES) {
      const { variant, capture } = stratum(variants, captures, role, arch, "normal", plan); linked[role] = capture;
      if (kind === "timing") validateObservation(envelope(row[role], variant), variant, plan, capture, operation);
      else { keys(row[role], "variant_id source_sha raw time_text"); const { time_text, ...raw } = row[role]; validateMemory(envelope(raw, variant), time_text, variant, plan, capture, operation); }
    }
    validateCapturePair(linked.base, linked.head);
  }
}
export function assertCompleteAllocations(rows, variants, captures) {
  validateBindings(variants); const plans = catalog(); assert.equal(rows.length, ARCHES.length * OPERATIONS.length * plans.length * ROLES.length);
  let index = 0;
  for (const arch of ARCHES) for (const operation of OPERATIONS) for (const plan of plans) for (const role of ROLES) {
    const row = rows[index++]; keys(row, "arch operation case_id role observation");
    assert.equal(row.arch, arch); assert.equal(row.operation, operation); assert.equal(row.case_id, plan.case.id); assert.equal(row.role, role);
    const { variant, capture } = stratum(variants, captures, role, arch, "instrumented", plan);
    validateObservation(envelope(row.observation, variant), variant, plan, capture, operation);
    const other = stratum(variants, captures, role === "base" ? "head" : "base", arch, "instrumented", plan); validateCapturePair(role === "base" ? capture : other.capture, role === "head" ? capture : other.capture);
  }
}
export function validateCapture(raw, artifacts, variant, plan) {
  assert(builds.has(variant), "Cargo/ELF binding required before capture"); declaredPlan(plan);
  return captureArtifacts(raw, artifacts, variant, plan);
}
export function validateCaptures(rows, variants) {
  validateBindings(variants); const plans = catalog(); assert.equal(rows.length, variants.length * plans.length); const result = new Map(); let index = 0;
  for (const variant of variants) for (const plan of plans) {
    const row = rows[index++]; keys(row, "variant_id source_sha case_id raw artifacts");
    assert.equal(row.variant_id, variant.id); assert.equal(row.source_sha, variant.sha); assert.equal(row.case_id, plan.case.id);
    const capture = validateCapture(row.raw, row.artifacts, variant, plan); const key = `${variant.id}/${plan.case.id}`; assert(!result.has(key)); result.set(key, capture);
  }
  for (const arch of ARCHES) for (const mode of MODES) for (const plan of plans) validateCapturePair(result.get(`base-${arch}-${mode}/${plan.case.id}`), result.get(`head-${arch}-${mode}/${plan.case.id}`));
  for (const plan of plans) {
    const anchor = result.get(`base-x86_64-normal/${plan.case.id}`);
    for (const variant of variants) {
      const capture = result.get(`${variant.id}/${plan.case.id}`);
      for (const file of ["source.txt", "individual.packet", "registry.json", "reference.packet"]) assert.equal(capture.hashes[file], anchor.hashes[file], `cross-architecture/instrumentation reference drift: ${file}`);
      const roleAnchor = result.get(`${variant.role}-x86_64-normal/${plan.case.id}`);
      for (const file of ["cold.packet", "repeat.packet"]) assert.equal(capture.hashes[file], roleAnchor.hashes[file], `same-source target/instrumentation packet drift: ${file}`);
    }
  }
  return result;
}
