/** Synthetic controls only: no process launch, Rust build, product request or measurement. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { canonical, get, parse, record, sha256 } from "./guards.mts";
import { BASELINE, CANDIDATE, PACKETS } from "./plan.mts";
import type { Build, Cell, Manifest } from "./manifest.mts";
import { cli } from "./build-preflight.mts";
import { AGGREGATE_BUDGET_MS, COMMAND_BUDGET_MS, Budget, decode, elf, gitBlob, parseIndex } from "./build-preflight-runtime.mts";
import { VALIDATION_CWD, VALIDATION_ENV, validateBuildPreflightEvidence, validateLane, validateOutput, validationArgv } from "./build-preflight-evidence.mts";
import type { BuildIdentity } from "./build-preflight-evidence.mts";

const scalar = { kind: "object", fields: { result: { kind: "string" }, optional: { kind: "nullable", item: { kind: "unsigned" } } } };
const workShape = { kind: "object", fields: { stable: { kind: "object", fields: { selected: { kind: "boolean" }, reports_equal: { kind: "boolean" } } }, identity_receipt: { kind: "object", fields: { kind: { kind: "literal", value: "none" } } } } };
const cells: Cell[] = PACKETS.flatMap((packet) => Array.from({ length: packet === "D" ? 12 : packet === "S" ? 20 : 50 }, (_, index) => ({ packet, id: `${packet.toLowerCase()}.${index}`, repetitions: 200, window: "whole-request", input: { source: `synthetic-${packet}-${index}` }, options: { hoist: index % 2 === 0 }, wire_shape: scalar,
  work_shape: { B: workShape, C: workShape }, work_assertions: { B: [{ path: ["stable", "selected"], equals: true }], C: [{ path: ["stable", "selected"], equals: true }] }, identity_contract: { kind: "none" }, acceptance: packet === "Q" && index < 10 ? "observational-hold" : "required", acceptance_hold_reason: packet === "Q" && index < 10 ? "unavailable internal host counters" : null })));
const builds: Build[] = PACKETS.flatMap((packet) => {
  const sides: ("B" | "C")[] = ["B", "C"];
  return sides.flatMap((side) => [false, true].map((instrumented) => ({ id: `${packet}-${side}-${instrumented ? "instruction" : "native"}`, packet, side, instrumented, manifest_path: `Cargo.${side}.toml`, lock_path: `Cargo.${side}.lock`, package: "vize_l3_production_profile", target_name: "probe", features: [], artifact_features: [], feature_graph: {}, target_dir: `/tmp/l3-owner-build/targets/${packet}-${side}-${instrumented}`, expected_source: side === "B" ? BASELINE : CANDIDATE,
    metadata_source: { path: "synthetic.json", sha256: sha256("synthetic metadata"), roots: { source: "/synthetic/source", package: "/synthetic/package", cargo_home: "/synthetic/cargo", metadata_target: "/synthetic/target" }, preparation_only: true, receipt_files: [] } })));
});
const manifest: Manifest = { schema: "vize.l3-owner-perf-manifest.v1", files: [], cells, builds, rustc_sha256: sha256("synthetic rustc"), cargo_sha256: sha256("synthetic cargo"), rustc_vv: "synthetic", cargo_version: "synthetic", release_profile: {}, proposal_sha256: sha256("synthetic proposal") };
const binaries: BuildIdentity[] = builds.map((build) => ({ id: build.id, source: build.expected_source, bytes: 1000, sha256: sha256(`synthetic-${build.id}`) }));
function stdout(build: Build): string {
  const selected = cells.filter((cell) => cell.packet === build.packet);
  return [JSON.stringify({ schema: "vize.l3-owner-preflight.v1", type: "process", mode: "validate", packet: build.packet, cells_count: selected.length, instruction_requested: false, measurement_windows: 0 }), ...selected.map((cell) => {
    const wire = { result: "complete synthetic response", optional: null }, work = { stable: { selected: true, reports_equal: true }, identity_receipt: { kind: "none" } };
    return JSON.stringify({ schema: "vize.l3-owner-preflight.v1", type: "validation", packet: build.packet, cell_id: cell.id, input: cell.input, input_sha256: sha256(canonical(cell.input)), options: cell.options, options_sha256: sha256(canonical(cell.options)), wire, wire_sha256: sha256(canonical(wire)), work, work_sha256: sha256(canonical(work)) });
  })].join("\n") + "\n";
}
function receipts(): Record<string, unknown>[] {
  return builds.map((build, ordinal) => ({ ordinal, build_id: build.id, source_sha: build.expected_source, binary_sha256: get(binaries, ordinal, "binary").sha256, argv: validationArgv(build), env: VALIDATION_ENV, cwd: VALIDATION_CWD, status: { code: 0, signal: null, error: null }, capture_refusal: null, stdout: stdout(build), stderr: "" }));
}
function bundle(rows = receipts()) { return { schema: "vize.l3-owner-build-preflight-evidence.v1", manifest_sha256: sha256("synthetic manifest"), processes: rows }; }
function edit(row: Record<string, unknown>, change: (values: Record<string, unknown>[]) => void): void {
  const text = row.stdout; assert.equal(typeof text, "string"); if (typeof text !== "string") throw new Error("synthetic stdout absent");
  const rows = text.trimEnd().split("\n").map((value) => record(parse(value))); change(rows); row.stdout = rows.map((value) => JSON.stringify(value)).join("\n") + "\n";
}
function refuses(change: (rows: Record<string, unknown>[]) => void, reason: RegExp): void { const rows = receipts(); change(rows); assert.throws(() => validateBuildPreflightEvidence(bundle(rows), manifest, sha256("synthetic manifest"), binaries), reason); }

test("all12 actual-shaped receipts account for328 rows/82wires/164work and retain10scope holds", () => {
  const result = validateBuildPreflightEvidence(bundle(), manifest, sha256("synthetic manifest"), binaries);
  assert.equal(result.validation_rows, 328); assert.equal(result.unique_cells, 82); assert.equal(result.source_work_witnesses, 164); assert.equal(result.measurement_windows, 0); assert.equal(result.performance_evidence, false); assert.equal(result.host_scope_holds.length, 10);
});
test("each of6lanes accepts exactly2recipes and reports partial-only counts", () => {
  for (const packet of PACKETS) for (const side of ["B", "C"]) {
    assert.ok(side === "B" || side === "C"); const selected = builds.filter((build) => build.packet === packet && build.side === side);
    const rows = receipts().filter((row) => selected.some((build) => build.id === row.build_id)), images = binaries.filter((image) => selected.some((build) => build.id === image.id));
    const result = validateLane(packet, side, rows, manifest, images); assert.equal(result.partial_only, true); assert.equal(result.build_count, 2); assert.equal(result.validation_rows, 2 * cells.filter((cell) => cell.packet === packet).length);
    assert.throws(() => validateLane(packet, side, rows.slice(1), manifest, images), /exactly native/);
  }
});
test("signal/capture failures precede malformed partial output parsing", () => {
  refuses((rows) => { const row = get(rows, 0, "first"); row.status = { code: null, signal: "SIGKILL", error: "ETIMEDOUT" }; row.stdout = "partial"; }, /completion failed/);
  refuses((rows) => { const row = get(rows, 0, "first"); row.capture_refusal = "oversize"; row.stdout = "partial"; }, /capture refusal/);
});
test("validation forbids requested instrumentation/metric fields and fabricated compilefeature headers", () => {
  refuses((rows) => edit(get(rows, 0, "first"), (values) => { get(values, 0, "header").measurement_windows = 1; }), /metric-free/);
  refuses((rows) => edit(get(rows, 1, "instruction-feature"), (values) => { get(values, 0, "header").instruction_feature = true; }), /missing\/unknown/);
  refuses((rows) => edit(get(rows, 0, "first"), (values) => { get(values, 1, "case").metric = { elapsed_ns: 1 }; }), /missing\/unknown/);
  const build = get(builds, 0, "build"); assert.throws(() => validateOutput(stdout(build), "VIZE_INSTRUCTION_ALLOCATOR {}\n", build, manifest), /instrumentation marker/);
});
test("case omission/input changes and false positive route cannot substitute a successful output", () => {
  refuses((rows) => edit(get(rows, 0, "first"), (values) => { values.pop(); }), /one validation row/);
  refuses((rows) => edit(get(rows, 0, "first"), (values) => { const row = get(values, 1, "case"); row.input = { source: "different" }; row.input_sha256 = sha256(canonical(row.input)); }), /frozen source/);
  refuses((rows) => edit(get(rows, 0, "first"), (values) => { const row = get(values, 1, "case"); record(record(row.work).stable).selected = false; row.work_sha256 = sha256(canonical(row.work)); }), /positive actual route/);
});
test("full optional fields, recomputed cross-source wire divergence and source/binary swaps fail", () => {
  refuses((rows) => edit(get(rows, 0, "first"), (values) => { const row = get(values, 1, "case"); row.wire = { result: "omitted optional" }; row.wire_sha256 = sha256(canonical(row.wire)); }), /missing\/unknown/);
  refuses((rows) => edit(get(rows, 2, "candidate"), (values) => { const row = get(values, 1, "case"); record(row.wire).result = "candidate differs"; row.wire_sha256 = sha256(canonical(row.wire)); }), /full wire differs/);
  refuses((rows) => { get(rows, 0, "first").source_sha = CANDIDATE; }, /identity/);
  refuses((rows) => { get(rows, 0, "first").binary_sha256 = get(binaries, 1, "other").sha256; }, /identity/);
});
test("all12 receipt identities are required with no silently extra/missing successful lane", () => {
  const rows = receipts(); rows.pop(); assert.throws(() => validateBuildPreflightEvidence(bundle(rows), manifest, sha256("synthetic manifest"), binaries), /all12/);
  const wrong = receipts(); wrong.reverse(); assert.throws(() => validateBuildPreflightEvidence(bundle(wrong), manifest, sha256("synthetic manifest"), binaries), /identity/);
});
test("Git inventory explicitly preserves160000 commit entries and rejects unmerged/unknownmode", () => {
  const oid = "a".repeat(40), raw = `160000 ${oid} 0\tupstream/oxc\0` + `100644 ${oid} 0\tCargo.lock\0` + `120000 ${oid} 0\tlink\0`;
  const entries = parseIndex(raw); assert.equal(entries.length, 3); assert.equal(entries.find((entry) => entry.path === "upstream/oxc")?.mode, "160000");
  assert.throws(() => parseIndex(raw.replace(" 0\t", " 2\t")), /unmerged/); assert.throws(() => parseIndex(raw.replace("160000", "040000")), /unknown Git/);
  assert.equal(gitBlob(Buffer.from("hello\n")), "ce013625030ba8dba906f756967f9e9ca394464a"); assert.notEqual(gitBlob(Buffer.from("jello\n")), gitBlob(Buffer.from("hello\n")));
});
test("35min aggregate/15min percommand and UTF8/oversize/ELF guards are deterministic pure controls", () => {
  let clock = 0n; const budget = new Budget(() => clock); assert.equal(AGGREGATE_BUDGET_MS, 2_100_000); assert.equal(budget.timeout(), COMMAND_BUDGET_MS);
  clock = 2_050_000_000_000n; assert.equal(budget.timeout(), 50_000); clock = 2_100_001_000_000n; assert.throws(() => budget.timeout(), /budget exhausted/);
  assert.equal(decode(Buffer.from([255]), Buffer.alloc(0), 4).stdout, ""); assert.match(decode(Buffer.from("12345"), Buffer.alloc(0), 4).refusal ?? "", /cap/);
  const header = Buffer.alloc(65); Buffer.from([127, 69, 76, 70, 2, 1]).copy(header); header[18] = 62; assert.equal(elf(header).bytes, 65); header[18] = 183; assert.throws(() => elf(header), /x86_64/);
});
test("CLI is verify-only and newcontroller doesnotimport performance execution modules", () => {
  for (const flag of ["--execute", "--approval", "--time", "--instruction"]) assert.throws(() => cli([flag]), /rejects/);
  const source = readFileSync(new URL("./build-preflight.mts", import.meta.url), "utf8"); assert.doesNotMatch(source, /from ["']\.\/(?:launcher|evidence|statistics)\.mts/u);
});
