// Unit fixtures only. These do not execute Rust or constitute product evidence.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { SOURCE_BASE, SOURCE, HOOKS, TRAVERSALS, ALLOWED, FROZEN_OVERLAY, OVERLAY, EXAMPLE, TARGETS, catalog, registry, instances, isBatch, corrected } from "./catalog.mjs";
import { summarize, hookCounts, referencePacket } from "./capture-contract.mjs";
import { validateBuild, variantIds, validateCapture } from "./contract.mjs";
export const HEAD = { sha: "0ebf469c2b60b21de88f2de485ef4fa493b3bb0f", tree: "cdbac746fdd9d1d6b860d5562d7cd3a6ce696ab0" };
export const OVERLAYS = Object.fromEntries(Object.keys(FROZEN_OVERLAY).map((name) => [name, readFileSync(new URL(`fixtures/original24/${name}`, import.meta.url))]));
export const raw = (value, status = 0) => ({ stdout: `${JSON.stringify(value)}\n`, stderr: "", status, signal: null });
export const clone = (value) => structuredClone(value);
export function elf(arch) {
  const bits = TARGETS[arch].bits; const buffer = Buffer.alloc(160);
  buffer.set([127, 69, 76, 70, bits === 64 ? 2 : 1, 1, 1]);
  buffer.writeUInt16LE(3, 16); buffer.writeUInt16LE(TARGETS[arch].machine, 18); buffer.writeUInt32LE(1, 20);
  if (bits === 64) {
    buffer.writeBigUInt64LE(64n, 32); buffer.writeUInt16LE(64, 52); buffer.writeUInt16LE(56, 54); buffer.writeUInt16LE(1, 56);
    buffer.writeUInt32LE(1, 64); buffer.writeUInt32LE(5, 68); buffer.writeBigUInt64LE(128n, 72); buffer.writeBigUInt64LE(1n, 96); buffer.writeBigUInt64LE(1n, 104);
  } else {
    buffer.writeUInt32LE(52, 28); buffer.writeUInt16LE(52, 40); buffer.writeUInt16LE(32, 42); buffer.writeUInt16LE(1, 44);
    buffer.writeUInt32LE(1, 52); buffer.writeUInt32LE(128, 56); buffer.writeUInt32LE(1, 68); buffer.writeUInt32LE(1, 72); buffer.writeUInt32LE(5, 76);
  }
  buffer[128] = 0xc3; return buffer;
}
export function buildFixture(id = "head-x86_64-normal") {
  const [role, arch, mode] = id.split("-"); const triple = TARGETS[arch].triple;
  const source = `/sources/${role}`, target = `/targets/${id}`;
  const executable = `${target}/${triple}/ci-opt/examples/${EXAMPLE}`;
  const binary = elf(arch);
  const binding = { id, role, arch, mode, sha: role === "base" ? SOURCE_BASE : HEAD.sha, tree: role === "base" ? "93448958a32af2419e3b43ebbf6fdb6d4e7da53e" : HEAD.tree, source_root: source, target_root: target, executable, elf_sha256: createHash("sha256").update(binary).digest("hex") };
  const records = [{ reason: "compiler-artifact", fresh: false, executable, manifest_path: `${source}/crates/vize_patina/Cargo.toml`, package_id: `path+file://${source}/crates/vize_patina#vize_patina@0.1.0`, target: { name: EXAMPLE, src_path: `${source}/${OVERLAY}`, kind: ["example"], crate_types: ["bin"] }, features: [], profile: { opt_level: "3", test: false, debug_assertions: false, overflow_checks: false, debuginfo: 0 } }, { reason: "build-finished", success: true }];
  const dependencyRoot = `/targets/cargo-home/registry/src/index.crates.io-1949cf8c6b5b557f/smallvec-1.16.3`;
  records.splice(1, 0, { reason: "compiler-artifact", package_id: "registry+https://github.com/rust-lang/crates.io-index#smallvec@1.16.3", manifest_path: `${dependencyRoot}/Cargo.toml`, target: { kind: ["lib"], crate_types: ["lib"], name: "smallvec", src_path: `${dependencyRoot}/src/lib.rs`, edition: "2018", doc: true, doctest: true, test: true }, profile: { opt_level: "3", debuginfo: 0, debug_assertions: false, overflow_checks: false, test: false }, features: role === "head" ? ["const_generics", "serde", "union"] : ["serde", "union"], filenames: [`${target}/${triple}/ci-opt/deps/libsmallvec-0123456789abcdef.rlib`, `${target}/${triple}/ci-opt/deps/libsmallvec-0123456789abcdef.rmeta`], executable: null, fresh: false });
  const rustc = `/rustup/toolchains/1.100.0-x86_64-unknown-linux-gnu/bin/rustc --crate-name ${EXAMPLE} --target ${triple} -C opt-level=3 -C lto=thin -C codegen-units=16 --check-cfg 'cfg(callback_constructor_instrumented)'${mode === "instrumented" ? " --cfg callback_constructor_instrumented" : ""}`;
  return { binding, records, rustc, binary };
}
export function build(id) { const f = buildFixture(id); return validateBuild(f.binding, f.records, f.rustc, f.binary, HEAD, OVERLAYS); }
let bindings;
export function variants() { return bindings ??= variantIds().map(build); }
const source = Buffer.from(SOURCE); const locate = (s) => source.indexOf(s);
const full = HOOKS.map((hook) => {
  if (hook === "document") return { rule: 0, hook, owner: 0, start: 0, end: 0 };
  if (["element", "attributes", "exit"].includes(hook)) return { rule: 0, hook, owner: 0, start: 0, end: source.length };
  const start = hook === "binding" ? 5 : hook === "directive" ? locate("v-probe") : hook === "text" ? locate("雪😀", locate(">") + 1) : hook === "interpolation" ? locate("{{") : hook === "conditional" ? locate("<template") : locate("<i ");
  return { rule: 0, hook, owner: ["binding", "directive"].includes(hook) ? 0 : start, start, end: start + (hook === "text" ? 7 : 1) };
});
const individual = TRAVERSALS.map((mode) => [mode, full.filter((event) => ALLOWED[mode].includes(event.hook))]);
const templates = new Map();
export function captureFixture(variant, plan) {
  let template = templates.get(plan.case.id);
  if (!template) {
    const rows = registry(plan), reference = referencePacket(individual, rows), modes = instances(plan);
    const legacy = reference.filter((event) => !(event.hook === "element" && isBatch(modes[event.rule])));
    template = { rows, reference, legacy }; templates.set(plan.case.id, template);
  }
  const missing = variant.role === "base" && corrected(plan); const actual = missing ? template.legacy : template.reference;
  const witness = { schema: 1, command: "capture", case_id: plan.case.id, pointer_bits: variant.bits, executable: variant.executable, plan, status: missing ? "legacy-missing-batch-elements" : "complete", parity: !missing, parser_clean: true, hook_order: HOOKS, expected: summarize(template.reference), observed: summarize(actual), expected_hook_counts: hookCounts(template.reference), observed_hook_counts: hookCounts(actual), repeat_matches: true };
  const artifacts = { "source.txt": SOURCE, "individual.packet": JSON.stringify(individual), "registry.json": JSON.stringify(template.rows), "reference.packet": JSON.stringify(template.reference), "cold.packet": JSON.stringify(actual), "repeat.packet": JSON.stringify(actual), "witness.json": JSON.stringify(witness) };
  return { raw: raw(witness, missing ? 2 : 0), artifacts };
}
const captures = new Map();
export function capture(variant, plan) {
  const key = `${variant.id}/${plan.case.id}`;
  if (!captures.has(key)) { const f = captureFixture(variant, plan); captures.set(key, validateCapture(f.raw, f.artifacts, variant, plan)); }
  return captures.get(key);
}
export function common(command, variant, plan, cap, operation) {
  const comparable = operation === "construct" || !corrected(plan);
  return { schema: 1, observer: "callback-constructor", command, case_id: plan.case.id, operation, pointer_bits: variant.bits, allocator: variant.mode === "normal" ? "system" : "counting-system", instrumented: variant.mode === "instrumented", plan, capture_status: cap.witness.status, capture_parity: cap.witness.parity, comparable, comparability: comparable ? "same-work" : "non-comparable-functional-correction", actual_markup_rules_bytes: variant.bits === 64 ? 904 : 452 };
}
export function observation(variant, plan, cap, operation) {
  const iterations = operation === "construct" ? plan.case.construct_iterations : plan.case.callback_iterations;
  const instrumented = variant.mode === "instrumented";
  const window = (n) => ({ ...(n ? { iterations: n } : {}), elapsed_ns: 100, calls: instrumented ? 0 : null, peak_bytes_over_start: instrumented ? 0 : null, live_bytes_change: instrumented ? 0 : null, ...(operation === "callbacks" ? { summary: { count: cap.witness.observed.count * (n || 1), checksum: Math.imul(cap.witness.observed.checksum, n || 1) >>> 0 } } : {}) });
  return { ...common("observe", variant, plan, cap, operation), cold: window(), warm: window(iterations) };
}
export function memory(variant, plan, cap, operation) { return { ...common("memory", variant, plan, cap, operation), iterations: 16, summary: operation === "construct" ? { count: 0, checksum: 0 } : { count: cap.witness.observed.count * 16, checksum: Math.imul(cap.witness.observed.checksum, 16) >>> 0 } }; }
export const TIME = "Maximum resident set size (kbytes): 12\nExit status: 0\n";
export const plans = catalog();
