/** Synthetic controls only. No Cargo, benchmark, wall-time sampling, Valgrind or child launch. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { array, canonical, get, parse, record, sha256 } from "./guards.mts";
import { BASELINE, BASELINE_TREE, CANDIDATE, CANDIDATE_TREE, GUEST_CWD, INVOCATIONS, MAX_SINGLE_DUMP_BYTES, PACKETS, PATCH_SHA256, SCHEDULE, SCHEDULE_SHA256, guestArgv, guestEnvironment, side } from "./plan.mts";
import type { Label, Mode, Packet } from "./plan.mts";
import { PARSER_PATH, PARSER_SHA256, PROPOSAL_SHA256, parseManifest, validateShape, validateShapeDescription } from "./manifest.mts";
import type { Build, Cell, Manifest } from "./manifest.mts";
import { cargoArtifacts, metadataGraph, PACKAGE_ALIAS } from "./cargo.mts";
import { instructionId, validateEvidence, validateReceiptStream } from "./evidence.mts";
import type { BinaryIdentity, ExistingParsers } from "./evidence.mts";
import { binomial, pairedStats } from "./statistics.mts";
import { validateIdentityReceipt } from "./identity.mts";
import { approvalReceipt, argumentsFor, decodeRawOutput } from "./launcher.mts";
import { projectMetadata } from "./metadata.mts";
import { cellPolicies, mergePreparedManifest } from "./prepare-manifest.mts";

const parserRoot = process.env.VIZE_PERF_PARSER_ROOT;
if (!parserRoot) throw new Error("VIZE_PERF_PARSER_ROOT must identify the reviewed actual repository parser");
const parserFile = join(parserRoot, PARSER_PATH); assert.equal(sha256(readFileSync(parserFile)), PARSER_SHA256);
const imported: unknown = await import(pathToFileURL(parserFile).href);
function parser(name: string): (input: string) => unknown {
  const fn = record(imported)[name]; if (typeof fn !== "function") throw new Error("actual parser export absent");
  return (input) => { const result: unknown = Reflect.apply(fn, undefined, [input]); return result; };
}
const parsers: ExistingParsers = { parseCallgrind: parser("parseCallgrind"), parseIdentities: parser("parseIdentities") };
const successful = { code: 0, signal: null, error: null };
const syntheticRoots = { source: "/synthetic/source", package: "/synthetic/package", cargo_home: "/synthetic/cargo", metadata_target: "/synthetic/target" };
const shape = { kind: "object", fields: { full: { kind: "string" }, optional: { kind: "nullable", item: { kind: "unsigned" } } } };
const workShape = { kind: "object", fields: { stable: { kind: "object", fields: { native_selected: { kind: "boolean" }, actual_report: { kind: "string" } } }, identity_receipt: { kind: "object", fields: { kind: { kind: "literal", value: "none" } } } } };
function fixtures(): Cell[] {
  return PACKETS.flatMap((packet) => Array.from({ length: packet === "D" ? 12 : packet === "S" ? 20 : 50 }, (_, index) => ({
    packet, id: `${packet.toLowerCase()}/${index}`, repetitions: packet === "D" ? 2000 : 200,
    window: "whole-request", acceptance: "required", acceptance_hold_reason: null, input: { source: `synthetic-${packet}-${index}` }, options: { hoist: index % 2 === 0 }, wire_shape: shape,
    work_shape: { B: workShape, C: workShape },
    work_assertions: { B: [{ path: ["stable", "native_selected"], equals: true }], C: [{ path: ["stable", "native_selected"], equals: true }] }, identity_contract: { kind: "none" },
  })));
}
function recipes(): Build[] {
  return PACKETS.flatMap((packet) => {
    const sides: ("B" | "C")[] = ["B", "C"];
    return sides.flatMap((source) => [false, true].map((instrumented) => {
      const id = `${packet}-${source}-${instrumented ? "ir" : "native"}`;
      const rootFeatures = [source === "B" ? "baseline-api" : "candidate-api", packet === "D" ? "direct" : packet === "S" ? "shipping" : "queries", ...(packet === "Q" && source === "C" ? ["query-reference"] : [])];
      return { id, packet, side: source, instrumented, manifest_path: "Cargo.toml", lock_path: "Cargo.lock", package: "vize_l3_production_profile", target_name: "probe",
        features: [...rootFeatures, ...(instrumented ? ["davinci_harness/instruction-counts"] : [])], artifact_features: rootFeatures,
        feature_graph: { schema: "vize.cargo-metadata-projection.v1", graph: { workspace_root: "$PACKAGE", target_directory: "$METADATA_TARGET", packages: [{ id: "synthetic" }], resolve: { nodes: [{ id: "synthetic" }] } } },
        metadata_source: { path: `metadata/${id}.stdout.json`, sha256: sha256(`synthetic metadata ${id}`), roots: syntheticRoots, preparation_only: true,
          receipt_files: [{ kind: "stderr", path: `metadata/${id}.stderr.log`, sha256: sha256("synthetic warning") }, { kind: "status", path: `metadata/${id}.status.json`, sha256: sha256("synthetic status") }, { kind: "preparation", path: `metadata/${id}.preparation.json`, sha256: sha256("synthetic preparation") }] },
        target_dir: `/tmp/l3-owner-build/targets/${id}`, expected_source: source === "B" ? BASELINE : CANDIDATE };
    }));
  });
}
function manifest(): Manifest {
  return { schema: "vize.l3-owner-perf-manifest.v1", files: [], cells: fixtures(), builds: recipes(), rustc_sha256: sha256("synthetic rustc"), cargo_sha256: sha256("synthetic cargo"),
    rustc_vv: "synthetic rustc", cargo_version: "synthetic cargo", release_profile: {}, proposal_sha256: sha256("synthetic proposal") };
}
const model = manifest(), manifestSha = sha256("synthetic manifest"), cpu = 2;
const images: BinaryIdentity[] = model.builds.map((build) => ({ id: build.id, sha256: sha256(`synthetic-${build.id}`), bytes: 1000 }));
function stdout(packet: Packet, mode: Mode, label: Label): string {
  const cells = model.cells.filter((cell) => cell.packet === packet);
  return [JSON.stringify({ schema: "vize.l3-owner-perf.v1", type: "process", mode, allocator: "CountingAllocator<System>", packet, cells_count: cells.length, instrumented: mode === "instruction" }),
    ...cells.flatMap((cell) => {
      const wire = { full: "synthetic complete response", optional: null }, work = { stable: { native_selected: true, actual_report: "synthetic observer replay" }, identity_receipt: { kind: "none" } };
      return [{ schema: "vize.l3-owner-perf.v1", type: "case", packet, cell_id: cell.id, input: cell.input, input_sha256: sha256(canonical(cell.input)), options: cell.options, options_sha256: sha256(canonical(cell.options)), work, work_sha256: sha256(canonical(work)) },
        { schema: "vize.l3-owner-perf.v1", type: "sample", packet, cell_id: cell.id, ordinal: 0, repetitions: mode === "time" ? cell.repetitions : 1, mode, wire, wire_sha256: sha256(canonical(wire)), metric: mode === "time" ?
          { window: "whole-request-with-drop", elapsed_ns: label === "C" ? 900 : 1000 } : mode === "observe" ?
          { window: "whole-request-return", alloc_calls: 0, peak_bytes_over_start: 0, live_bytes_over_start: -32 } :
          { window: "whole-request-return", id: instructionId(packet, cell.id) } }].map((row) => JSON.stringify(row));
    })].join("\n") + "\n";
}
function dump(id: string | null, count: number, index: number) {
  const text = `version: 1\nevents: Ir\ntotals: ${count}\ndesc: Trigger: ${id === null ? "Program termination" : `Client Request: ${id}`}\n`;
  return { storage: "inline", name: id === null ? "active.callgrind" : `active.callgrind.${index}`, sha256: sha256(text), text };
}
function bundle(): Record<string, unknown> {
  return { schema: "vize.l3-owner-perf-evidence.v2", manifest_sha256: manifestSha, schedule: SCHEDULE,
    processes: INVOCATIONS.map((invocation, index) => {
      const build = model.builds.find((build) => build.packet === invocation.packet && build.side === side(invocation.label) && build.instrumented === (invocation.mode === "instruction")); assert.ok(build);
      const image = images.find((image) => image.id === build.id); assert.ok(image);
      const cells = model.cells.filter((cell) => cell.packet === invocation.packet);
      const stderr = invocation.mode === "instruction" ? "VIZE_INSTRUCTION_ALLOCATOR {\"preinitialized_bytes\":67108864}\n" + cells.map((cell) => "VIZE_INSTRUCTION_BENCH " + JSON.stringify({ bench_id: instructionId(cell.packet, cell.id), fixture: cell.id, window: "whole-request-return" })).join("\n") + "\n" : "";
      const dumps = invocation.mode === "instruction" ? [...cells.map((cell, offset) => dump(instructionId(cell.packet, cell.id), invocation.label === "C" ? 900 : 1000, offset + 1)), dump(null, 0, 0)] : [];
      return { ...invocation, launch_index: index, build_id: build.id, source_sha: build.expected_source, binary_sha256: image.sha256,
        argv: guestArgv(invocation.packet, invocation.mode), env: guestEnvironment(invocation.mode), cwd: GUEST_CWD, cpu, pid: 100 + index,
        started_ns: String(index * 20 + 1), finished_ns: String(index * 20 + 10), status: successful, capture_refusal: null, stdout: stdout(invocation.packet, invocation.mode, invocation.label), stderr, dumps };
    }) };
}
function receipt(value: Record<string, unknown>, predicate: (row: Record<string, unknown>) => boolean = () => true): Record<string, unknown> {
  const found = array(value.processes).map((row) => record(row)).find(predicate); assert.ok(found); return found;
}
function editRows(row: Record<string, unknown>, edit: (rows: Record<string, unknown>[]) => void): void {
  const lines = row.stdout; assert.equal(typeof lines, "string"); if (typeof lines !== "string") throw new Error("synthetic stdout missing");
  const rows = lines.trimEnd().split("\n").map((line) => record(parse(line))); edit(rows); row.stdout = rows.map((value) => JSON.stringify(value)).join("\n") + "\n";
}
function rejected(edit: (value: Record<string, unknown>) => void, expected: RegExp): void { const value = bundle(); edit(value); assert.throws(() => validateEvidence(value, model, manifestSha, images, cpu, parsers), expected); }

test("fixed schedule is frozen, balanced and has exactly408 receipts over82 cells", () => {
  assert.equal(sha256(canonical(SCHEDULE)), SCHEDULE_SHA256); assert.ok(Object.isFrozen(SCHEDULE));
  for (const block of SCHEDULE) assert.ok(Object.isFrozen(block.process_order));
  assert.equal(SCHEDULE.filter((block) => block.process_order.indexOf("B") < block.process_order.indexOf("C")).length, 16);
  assert.equal(INVOCATIONS.length, 408); assert.equal(model.cells.length, 82);
});
test("complete synthetic packet permits true zero allocations and signed retained-release deltas", () => {
  const result = validateEvidence(bundle(), model, manifestSha, images, cpu, parsers);
  assert.equal(result.closure_evidence, false); assert.equal(result.cells_count, 82); assert.equal(result.process_count, 408); assert.equal(result.timing_status, "supports-no-increase-under-stated-assumptions");
  assert.equal(get(result.cells, 0, "cell").allocation_repeats.B[0]?.live, -32);
});
test("rank25/joint82 and sign1/1640 are exact rather than old12-cell rules", () => {
  let tail = 0n; for (let k = 25; k <= 31; k++) tail += binomial(31, k);
  assert.equal(tail, 942649n); assert.ok(tail * 82n * 20n < 2147483648n);
  const pairs: [number, number][] = Array.from({ length: 31 }, (_, index) => [1000, index < 24 ? 900 : 1100]);
  const result = pairedStats(pairs); assert.equal(result.simultaneous_upper.rank, 25); assert.equal(result.no_increase_supported, false);
  const tied: [number, number][] = Array.from({ length: 31 }, (_, index) => [1000, index < 8 ? 1100 : 1000]); assert.equal(pairedStats(tied).regression_detected, false);
  assert.throws(() => pairedStats(pairs.slice(1)), /exactly31/);
});
test("A/A [6,26] never excuses B/C regression", () => {
  const value = bundle(); for (const raw of array(value.processes)) {
    const row = record(raw); if (row.mode !== "time") continue;
    editRows(row, (rows) => { for (const sample of rows) if (sample.type === "sample") record(sample.metric).elapsed_ns = row.label === "C" ? 1200 : row.label === "A2" ? 2000 : 1000; });
  }
  const result = validateEvidence(value, model, manifestSha, images, cpu, parsers); assert.equal(result.timing_status, "regression-detected");
  assert.equal(get(result.cells, 0, "cell").AA.aa_control_interval.lower_rank, 6); assert.equal(get(result.cells, 0, "cell").AA.aa_control_interval.upper_rank, 26);
});
test("A/A instability holds support without adjusting any B/C batch", () => {
  const value = bundle(); for (const raw of array(value.processes)) { const row = record(raw); if (row.mode === "time" && row.label === "A2") editRows(row, (rows) => { for (const sample of rows) if (sample.type === "sample") record(sample.metric).elapsed_ns = 1500; }); }
  const result = validateEvidence(value, model, manifestSha, images, cpu, parsers); assert.equal(result.timing_status, "inconclusive-control-instability");
  assert.deepEqual(get(result.cells, 0, "cell").BC.median, { numerator: "900", denominator: "1000" });
});
test("status-first refuses failed/signal receipts before malformed partial JSON", () => rejected((value) => { const row = receipt(value); row.status = { code: null, signal: "SIGKILL", error: null }; row.stdout = "incomplete"; }, /completion failed/));
test("raw conversion refuses oversize/invalidUTF8 without publishing replacement text", () => {
  assert.deepEqual(decodeRawOutput(Buffer.from("雪"), Buffer.from("ok"), 4), { stdout: "雪", stderr: "ok", refusal: null });
  const large = decodeRawOutput(Buffer.from("12345"), Buffer.alloc(0), 4); assert.match(large.refusal ?? "", /cap/); assert.equal(large.stdout, "");
  const invalid = decodeRawOutput(Buffer.from([0xff]), Buffer.alloc(0), 4); assert.match(invalid.refusal ?? "", /lossless UTF8/); assert.equal(invalid.stdout, "");
  rejected((value) => { const row = receipt(value); row.capture_refusal = "oversize raw buffer retained"; row.stdout = "incomplete"; }, /raw capture refusal/);
  rejected((value) => { const row = receipt(value); row.status = { code: null, signal: "SIGTERM", error: "ETIMEDOUT raw prefix retained" }; row.capture_refusal = "invalid trailing UTF8"; row.stdout = "incomplete"; }, /completion failed/);
});
test("missing receipt, changed order, source and A/A binary cannot pass", () => {
  rejected((value) => array(value.processes).pop(), /408/);
  rejected((value) => array(value.processes).reverse(), /launch order/);
  rejected((value) => { receipt(value, (row) => row.label === "B").source_sha = CANDIDATE; }, /custody/);
  rejected((value) => { receipt(value, (row) => row.label === "A1").binary_sha256 = sha256("wrong C image"); }, /custody/);
});
test("fixed guest argv/env order and nonoverlapping process windows are mandatory", () => {
  rejected((value) => { receipt(value).argv = ["/wrong", "D", "time"]; }, /fixed guest/);
  rejected((value) => { receipt(value).env = { LC_ALL: "C", LANG: "C", PATH: "/usr/bin:/bin" }; }, /insertion order/);
  rejected((value) => { record(array(value.processes)[1]).started_ns = "1"; }, /overlapping/);
});
test("complete alternating cells, input/options and exact timing windows cannot be bypassed", () => {
  rejected((value) => editRows(receipt(value), (rows) => { rows.splice(1, 2); }), /count/);
  rejected((value) => editRows(receipt(value), (rows) => { get(rows, 1, "case").input_sha256 = sha256("other"); }), /canonical hash/);
  rejected((value) => editRows(receipt(value), (rows) => { record(get(rows, 2, "sample").metric).window = "whole-request-return"; }), /destruction window/);
});
test("lossless wire fields and genuine native replay cannot be replaced by matching partial hashes", () => {
  rejected((value) => editRows(receipt(value), (rows) => { const sample = get(rows, 2, "sample"); sample.wire = { full: "omitted optional" }; sample.wire_sha256 = sha256(canonical(sample.wire)); }), /missing\/unknown/);
  rejected((value) => editRows(receipt(value), (rows) => { const row = get(rows, 1, "case"); record(record(row.work).stable).native_selected = false; row.work_sha256 = sha256(canonical(row.work)); }), /genuine work/);
});
test("observed signed live/peak/calls must repeat and cannot offset regressions", () => {
  rejected((value) => editRows(receipt(value, (row) => row.mode === "observe"), (rows) => { record(get(rows, 2, "sample").metric).live_bytes_over_start = -31; }), /repetition/);
  rejected((value) => { for (const raw of array(value.processes)) { const row = record(raw); if (row.mode === "observe" && row.label === "C") editRows(row, (rows) => { record(get(rows, 2, "sample").metric).alloc_calls = 1; }); } }, /regression/);
});
test("raw Ir requires exactrepeat, every client identity and one zero termination", () => {
  rejected((value) => array(receipt(value, (row) => row.mode === "instruction").dumps).pop(), /zero-Ir termination/);
  rejected((value) => { const row = receipt(value, (row) => row.mode === "instruction"); row.stderr = String(row.stderr).replace("VIZE_INSTRUCTION_BENCH", "missing"); }, /unique instrumented/);
  rejected((value) => { const row = receipt(value, (row) => row.mode === "instruction"), item = record(array(row.dumps)[0]); item.text = String(item.text).replace("events: Ir", "events: Ir Dr"); item.sha256 = sha256(String(item.text)); }, /only Ir/);
});
test("corrupt dump hashes, nonzero termination and unregistered fields fail", () => {
  rejected((value) => { record(array(receipt(value, (row) => row.mode === "instruction").dumps)[0]).sha256 = sha256("corruption"); }, /dump hash/);
  rejected((value) => { const rows = array(receipt(value, (row) => row.mode === "instruction").dumps), item = record(rows[rows.length - 1]); item.text = String(item.text).replace("totals: 0", "totals: 1"); item.sha256 = sha256(String(item.text)); }, /leaked/);
  rejected((value) => { value.aa_adjustment = 10; }, /missing\/unknown/);
});
test("closed recursive wire schema retains optional and authored tuple fields", () => {
  validateShape({ full: "all", optional: 0 }, shape, "wire");
  assert.throws(() => validateShape({ full: "all", optional: 0, hidden: "extra" }, shape, "wire"), /missing\/unknown/);
  assert.throws(() => validateShape([1], { kind: "tuple", items: [{ kind: "unsigned" }, { kind: "unsigned" }] }, "sections"), /tuple length/);
});
test("canonical JSON matches Rust UTF8 key order, including astral keys, and refuses lone surrogates", () => {
  assert.equal(canonical({ "🧭": 1, "\uE000": 2 }), '{"\uE000":2,"🧭":1}');
  assert.throws(() => canonical({ value: "\uD800" }), /lone surrogate/);
  assert.throws(() => canonical({ "\uD800": true }), /lone surrogate/);
});
test("raw global identities vary only through validated exact relations", () => {
  const rows = [0, 1, 2].map((index) => ({ ordinal: index, source: index === 0 ? "old" : "new", uri: "file:///Owner.vue", revision: index === 0 ? "500" : "503", version: index === 0 ? 7 : 8, language_id: "vue", same_arc_as_previous: index === 2, current_result: index === 0 ? "Superseded" : "ok", revision_ordinal: index === 0 ? 0 : 1, version_delta: index === 0 ? 0 : 1 }));
  const contract = { kind: "host", records: rows.map(({ revision, version, ...row }) => row) };
  validateIdentityReceipt({ kind: "host", records: rows }, contract);
  const changed = structuredClone(rows); get(changed, 1, "raw record").revision = "499"; assert.throws(() => validateIdentityReceipt({ kind: "host", records: changed }, contract), /increase monotonically/);
  const alias = structuredClone(rows); get(alias, 2, "alias").version = 9; assert.throws(() => validateIdentityReceipt({ kind: "host", records: alias }, contract), /owner metadata/);
});
test("actual Cargo artifact JSON binds source, feature and release profile and status first", () => {
  const build = get(model.builds, 0, "build"), target = { kind: ["bin"], crate_types: ["bin"], name: "probe", src_path: `${PACKAGE_ALIAS}/src/main.rs`, edition: "2024", doc: true, doctest: false, test: true };
  const emitted = { reason: "compiler-artifact", package_id: `path+file://${PACKAGE_ALIAS}#vize_l3_production_profile@0.0.0`, manifest_path: `${PACKAGE_ALIAS}/Cargo.toml`, target,
    profile: { opt_level: "3", debuginfo: 0, debug_assertions: false, overflow_checks: false, test: false }, features: build.artifact_features,
    filenames: [`${build.target_dir}/x86_64-unknown-linux-gnu/release/probe`], executable: `${build.target_dir}/x86_64-unknown-linux-gnu/release/probe`, fresh: false };
  const output = (value: unknown) => `${JSON.stringify(value)}\n${JSON.stringify({ reason: "build-finished", success: true })}\n`;
  assert.equal(cargoArtifacts(output(emitted), successful, build).executable, emitted.executable);
  assert.throws(() => cargoArtifacts("invalid", { code: 1, signal: null, error: null }, build), /completion failed/);
  assert.throws(() => cargoArtifacts(output({ ...emitted, features: [] }), successful, build), /artifact features/);
  assert.throws(() => cargoArtifacts(output({ ...emitted, executable: "/wrong/probe" }), successful, build), /executable/);
});
test("metadata full source-specific graph and unknown causes are not accepted", () => {
  const build = get(model.builds, 0, "build"); assert.throws(() => metadataGraph(JSON.stringify({ packages: [], resolve: { nodes: [] } }), successful, build, syntheticRoots), /packages absent/);
  assert.throws(() => cargoArtifacts('{"reason":"invented"}\n', successful, build), /unknown Cargo/);
});
test("typed manifest freezes exactly82 cells, closed field shapes and isolated shipping features", () => {
  const files = ["B", "C"].flatMap((scope) => [
    ...Array.from({ length: 5 }, (_, index) => ({ scope, path: `lock${index}`, sha256: sha256(`synthetic${index}`), role: "lock" })),
    { scope, path: "Cargo.toml", sha256: sha256("profile"), role: "profile" },
    { scope, path: PARSER_PATH, sha256: PARSER_SHA256, role: "parser" },
    { scope, path: "harness.rs", sha256: sha256("synthetic harness"), role: "harness" },
    { scope, path: "crates/vize_maestro/src/source_project/template.rs", sha256: sha256("synthetic owner"), role: "source" },
  ]);
  const value = { schema: model.schema, baseline: BASELINE, baseline_tree: BASELINE_TREE, candidate: CANDIDATE, candidate_tree: CANDIDATE_TREE,
    patch_sha256: PATCH_SHA256, proposal_sha256: PROPOSAL_SHA256, target: "x86_64-unknown-linux-gnu", toolchain: "1.100.0",
    files: [...files, { scope: "driver", path: "Cargo.toml", sha256: sha256("synthetic manifest"), role: "manifest" }, { scope: "driver", path: "Cargo.lock", sha256: sha256("synthetic lock"), role: "lock" },
      ...recipes().flatMap((build) => [{ scope: "driver", path: build.metadata_source.path, sha256: build.metadata_source.sha256, role: "metadata" }, ...build.metadata_source.receipt_files.map((receipt) => ({ scope: "driver", path: receipt.path, sha256: receipt.sha256, role: "metadata" }))])],
    cells: fixtures(), builds: recipes(), rustc_sha256: model.rustc_sha256, cargo_sha256: model.cargo_sha256, rustc_vv: model.rustc_vv, cargo_version: model.cargo_version,
    release_profile: { opt_level: "3", lto: "fat", codegen_units: 1, panic: "unwind", debug: false, overflow_checks: false, incremental: false } };
  assert.equal(parseManifest(value).cells.length, 82);
  const missing = structuredClone(value); missing.cells.pop(); assert.throws(() => parseManifest(missing), /exact cells/);
  const broadened = structuredClone(value), shipping = broadened.builds.find((build) => build.packet === "S"); assert.ok(shipping); shipping.artifact_features.push("queries"); assert.throws(() => parseManifest(broadened), /feature isolation/);
  const wildcard = structuredClone(value); get(wildcard.cells, 0, "first cell").wire_shape = { kind: "unknown" }; assert.throws(() => parseManifest(wildcard), /unknown shape/);
});
test("real82 authored descriptors pass the full parser until the exact unavailable Linux tool hash", () => {
  const prepared = record(parse(readFileSync(new URL("../source-preparation/manifest-preparation.json", import.meta.url), "utf8"))), draft = record(prepared.draft);
  assert.equal(prepared.schema, "vize.l3-owner-perf-manifest-preparation.v1"); assert.equal(prepared.runtime_authorized, false);
  const actual = array(draft.cells).map((value) => record(value)); assert.equal(actual.length, 82);
  const authored = ["direct", "shipping", "query"].flatMap((folder) => array(parse(readFileSync(new URL(`../src/${folder}/cells.json`, import.meta.url), "utf8"))));
  assert.equal(authored.length, 82);
  for (const [index, value] of authored.entries()) {
    const cell = record(value), row = get(actual, index, "real authored cell");
    for (const field of ["id", "packet", "repetitions", "window", "input", "options"]) assert.equal(canonical(row[field]), canonical(cell[field]), `authored ${field} changed`);
  }
  assert.equal(actual.filter((cell) => String(cell.id).includes("+")).length, 10);
  const unavailable = record(draft.rustc_sha256); assert.equal(unavailable.kind, "unavailable"); assert.match(String(unavailable.reason), /Linux/);
  // This exact refusal occurs after every cell/shape/build/source-pin/profile check.
  assert.throws(() => parseManifest(draft), (error: unknown) => error instanceof Error && error.message === "rustc_sha256: string required");
  const unsafe = structuredClone(draft); record(get(array(unsafe.cells), 0, "first real cell")).id = "d.bad;command";
  assert.throws(() => parseManifest(unsafe), /unsafe cell id/);
});
test("actual Ir instability and increases fail without selecting a minimum", () => {
  const editDump = (row: Record<string, unknown>, value: number) => { const item = record(get(array(row.dumps), 0, "first dump")); item.text = String(item.text).replace(/totals: \d+/u, `totals: ${value}`); item.sha256 = sha256(String(item.text)); };
  rejected((value) => editDump(receipt(value, (row) => row.mode === "instruction" && row.label === "C"), 901), /Ir repeat instability/);
  rejected((value) => { for (const raw of array(value.processes)) { const row = record(raw); if (row.mode === "instruction" && row.label === "C") editDump(row, 1001); } }, /Ir regression/);
});
test("indexed raw dumps load one at a time with exact hashes/bytes and refuse before oversized decode", () => {
  const value = bundle(), files = new Map<string, string>();
  for (const [index, raw] of array(value.processes).entries()) {
    const process = record(raw); if (process.mode !== "instruction") continue;
    process.dumps = array(process.dumps).map((value) => {
      const item = record(value), text = item.text; assert.equal(typeof text, "string"); if (typeof text !== "string") throw new Error("synthetic dump missing");
      const path = `raw/dumps/${index}/${String(item.name)}`; files.set(path, text);
      return { storage: "indexed", name: item.name, path, sha256: item.sha256, bytes: Buffer.byteLength(text) };
    });
  }
  let reads = 0;
  const indexed: ExistingParsers = { ...parsers, readDump: (reference) => { reads++; return files.get(reference.path); } };
  assert.equal(validateEvidence(value, model, manifestSha, images, cpu, indexed).cells_count, 82); assert.ok(reads > 0);
  assert.throws(() => validateEvidence(value, model, manifestSha, images, cpu, parsers), /physical raw dump reader/);
  const oversized = structuredClone(value), firstDump = record(array(receipt(oversized, (row) => row.mode === "instruction").dumps)[0]); firstDump.bytes = MAX_SINGLE_DUMP_BYTES + 1; reads = 0;
  assert.throws(() => validateEvidence(oversized, model, manifestSha, images, cpu, indexed), /single-dump decode cap/); assert.equal(reads, 0);
  const corrupt = structuredClone(value), corruptDump = record(array(receipt(corrupt, (row) => row.mode === "instruction").dumps)[0]); corruptDump.sha256 = sha256("other physical dump");
  assert.throws(() => validateEvidence(corrupt, model, manifestSha, images, cpu, indexed), /dump hash/);
});
test("default launcher is verify-only and null root approval prevents every runtime branch", () => {
  const config = argumentsFor(["--manifest", "/fixture/manifest.json", "--B", "/fixture/B", "--C", "/fixture/C", "--driver", "/fixture/driver", "--output", "/fixture/output"]);
  assert.equal(config.execute, false); assert.throws(() => approvalReceipt("{}", config, sha256("manifest"), sha256("tools")), /digest is null/);
  assert.throws(() => argumentsFor(["--execute", "--verify-only"]), /conflict/);
});
test("lazy raw receipt validation enforces exact inventory without an aggregate JSON string", () => {
  const value = bundle(), receipts = array(value.processes), header = { schema: value.schema, manifest_sha256: value.manifest_sha256, schedule: value.schedule };
  function* all(): Generator<unknown> { yield* receipts; }
  assert.equal(validateReceiptStream(header, all(), model, manifestSha, images, cpu, parsers).cells_count, 82);
  function* missing(): Generator<unknown> { yield* receipts.slice(0, -1); }
  assert.throws(() => validateReceiptStream(header, missing(), model, manifestSha, images, cpu, parsers), /missing process/);
  function* extra(): Generator<unknown> { yield* receipts; yield get(receipts, 0, "extra"); }
  assert.throws(() => validateReceiptStream(header, extra(), model, manifestSha, images, cpu, parsers), /extra process/);
});
test("closed recursive named schemas retain every node and reject unknown enums/cycles", () => {
  const recursive = { kind: "definitions", defs: { Node: { kind: "object", fields: { kind: { kind: "enum", values: ["leaf", "branch"] }, children: { kind: "array", item: { kind: "ref", name: "Node" } } } } }, root: { kind: "ref", name: "Node" } };
  validateShapeDescription(recursive); validateShape({ kind: "branch", children: [{ kind: "leaf", children: [] }] }, recursive, "tree");
  assert.throws(() => validateShape({ kind: "other", children: [] }, recursive, "tree"), /unknown enum/);
  assert.throws(() => validateShapeDescription({ kind: "enum", values: ["same", "same"] }), /duplicate/);
  assert.throws(() => validateShapeDescription({ kind: "ref", name: "Missing" }), /unknown shape ref/);
  assert.throws(() => validateShape(null, { kind: "definitions", defs: { Loop: { kind: "ref", name: "Loop" } }, root: { kind: "ref", name: "Loop" } }, "cycle"), /nonproductive/);
});
test("typed Cargo path projection preserves all versions/features/edges and authored path-looking metadata", () => {
  const raw = { version: 1, workspace_root: syntheticRoots.package, target_directory: syntheticRoots.metadata_target, build_directory: syntheticRoots.metadata_target,
    workspace_members: [`path+file://${syntheticRoots.package}#probe@0.0.0`], workspace_default_members: [`path+file://${syntheticRoots.package}#probe@0.0.0`],
    packages: [{ id: `path+file://${syntheticRoots.package}#probe@0.0.0`, name: "probe", version: "0.0.0", manifest_path: `${syntheticRoots.package}/Cargo.toml`, license_file: null, readme: "README.md",
      targets: [{ src_path: `${syntheticRoots.package}/src/main.rs` }], dependencies: [{ path: `${syntheticRoots.source}/crate`, version: "=1.0.0" }], metadata: { authored: `${syntheticRoots.source}/must-stay-verbatim` } }],
    resolve: { root: `path+file://${syntheticRoots.package}#probe@0.0.0`, nodes: [{ id: `path+file://${syntheticRoots.package}#probe@0.0.0`, features: ["shipping"], dependencies: [], deps: [] }] } };
  const projected = record(projectMetadata(raw, syntheticRoots)), graph = record(projected.graph), pkg = record(array(graph.packages)[0]);
  assert.equal(pkg.manifest_path, "$PACKAGE/Cargo.toml"); assert.equal(record(pkg.metadata).authored, `${syntheticRoots.source}/must-stay-verbatim`); assert.equal(pkg.version, "0.0.0");
  const bad = structuredClone(raw); get(bad.packages, 0, "package").manifest_path = "/foreign/Cargo.toml"; assert.throws(() => projectMetadata(bad, syntheticRoots), /outside all/);
});
test("policy merger cannot learn fields from outputs or freeze missing native/Ir graphs", () => {
  const rows = fixtures(), descriptors = rows.map(({ id, packet, repetitions, window, input, options }) => ({ id, packet, repetitions, window, input, options }));
  const policies = rows.map(({ id, wire_shape, work_shape, work_assertions, identity_contract, acceptance, acceptance_hold_reason }) => ({ id, wire_shape, work_shape, work_assertions, identity_contract, acceptance, acceptance_hold_reason }));
  const wrapped = cellPolicies({ schema: "vize.l3-owner-perf-cell-policies.v1", definitions: {}, cells: policies }); assert.equal(wrapped.length, 82);
  const unavailable = { kind: "unavailable", reason: "awaiting actual Linux source-only host preflight receipt" };
  const draft = { builds: recipes().map((build) => ({ ...build, feature_graph: null, metadata_source: null })), files: [], rustc_sha256: unavailable, cargo_sha256: unavailable, rustc_vv: "known source-preparation text", cargo_version: "known source-preparation text" };
  assert.throws(() => mergePreparedManifest(draft, descriptors, wrapped, [], []), /cannot freeze: missing metadata/);
  const partial = record(mergePreparedManifest(draft, descriptors, wrapped, [], [], true)); assert.equal(partial.runtime_authorized, false); assert.equal(array(partial.missing_metadata_builds).length, 12); assert.equal(array(partial.missing_runtime_tool_identity).length, 2);
  assert.throws(() => mergePreparedManifest(draft, descriptors, wrapped.slice(1), [], []), /missing source-derived policy/);
});
