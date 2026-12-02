/** Closed full-response correctness validation. No clocks, counters or performance decisions. */
import { array, canonical, equal, fields, get, hash, parse, record, requireThat, sha256, string, unique } from "./guards.mts";
import { completion } from "./cargo.mts";
import { validateAssertions, validateShape } from "./manifest.mts";
import type { Build, Manifest } from "./manifest.mts";
import { validateIdentityReceipt } from "./identity.mts";

const SCHEMA = "vize.l3-owner-preflight.v1";
export const VALIDATION_ENV = Object.freeze({ PATH: "/usr/bin:/bin", LANG: "C", LC_ALL: "C" });
export const VALIDATION_CWD = "/tmp/l3-owner-correctness";
export const VALIDATION_PROBE = `${VALIDATION_CWD}/probe`;
export function validationArgv(build: Build): string[] { return [VALIDATION_PROBE, build.packet, "validate"]; }
interface Row { id: string; wire_sha256: string; stable_work_sha256: string; source: string; acceptance: string; hold_reason: string | null }
function hashed(value: unknown, expected: unknown, where: string): string {
  const raw = canonical(value), actual = sha256(raw); equal(hash(expected, where), actual, `${where} complete hash`); return actual;
}
export function validateOutput(stdout: string, stderr: string, build: Build, manifest: Manifest): Row[] {
  requireThat(!/^VIZE_(?:INSTRUCTION|ALLOCATION)_/mu.test(stderr) && !/^==\d+==/mu.test(stderr), "correctness path emitted measurement/instrumentation marker");
  requireThat(stdout.endsWith("\n"), "validation JSONL must have complete final newline");
  const cells = manifest.cells.filter((cell) => cell.packet === build.packet), lines = stdout.slice(0, -1).split("\n");
  requireThat(lines.length === cells.length + 1 && lines.every((line) => line.length > 0), "exact process plus one validation row per cell required");
  const header = record(parse(get(lines, 0, "validation header")));
  fields(header, ["schema", "type", "mode", "packet", "cells_count", "instruction_requested", "measurement_windows"], "validation process");
  equal(header, { schema: SCHEMA, type: "process", mode: "validate", packet: build.packet, cells_count: cells.length, instruction_requested: false, measurement_windows: 0 }, "metric-free validation header");
  return cells.map((cell, index) => {
    const row = record(parse(get(lines, index + 1, "actual validation row")));
    fields(row, ["schema", "type", "packet", "cell_id", "input", "input_sha256", "options", "options_sha256", "wire", "wire_sha256", "work", "work_sha256"], "full validation row");
    equal([row.schema, row.type, row.packet, row.cell_id], [SCHEMA, "validation", cell.packet, cell.id], "validation identity/order");
    hashed(row.input, row.input_sha256, "input"); hashed(row.options, row.options_sha256, "options");
    equal(row.input, cell.input, "frozen source input"); equal(row.options, cell.options, "frozen public options");
    const wire = hashed(row.wire, row.wire_sha256, "wire"); validateShape(row.wire, cell.wire_shape, `${cell.id} full public wire`);
    hashed(row.work, row.work_sha256, "work"); validateShape(row.work, cell.work_shape[build.side], `${cell.id} source work`);
    validateAssertions(row.work, cell.work_assertions[build.side], `${cell.id} positive actual route`);
    const work = record(row.work); fields(work, ["stable", "identity_receipt"], "complete work wrapper"); validateIdentityReceipt(work.identity_receipt, cell.identity_contract);
    return { id: cell.id, wire_sha256: wire, stable_work_sha256: sha256(canonical(work.stable)), source: build.side, acceptance: cell.acceptance, hold_reason: cell.acceptance_hold_reason };
  });
}
export interface BuildIdentity { id: string; source: string; sha256: string; bytes: number }
function receiptRows(value: unknown, build: Build, ordinal: number, manifest: Manifest, binaries: readonly BuildIdentity[]): Row[] {
  const receipt = record(value); completion(receipt.status, "actual validation process"); equal(receipt.capture_refusal, null, "raw capture refusal");
  fields(receipt, ["ordinal", "build_id", "source_sha", "binary_sha256", "argv", "env", "cwd", "status", "capture_refusal", "stdout", "stderr"], "actual validation receipt");
  const binary = binaries.find((entry) => entry.id === build.id); requireThat(binary !== undefined && binary.bytes > 64, "actual retained ELF identity missing");
  equal([receipt.ordinal, receipt.build_id, receipt.source_sha, receipt.binary_sha256, binary.source], [ordinal, build.id, build.expected_source, binary.sha256, build.expected_source], "source/recipe/binary identity");
  equal([receipt.argv, receipt.env, receipt.cwd], [validationArgv(build), VALIDATION_ENV, VALIDATION_CWD], "fixed correctness guest context");
  equal(Object.keys(record(receipt.env)), Object.keys(VALIDATION_ENV), "closed environment order");
  return validateOutput(string(receipt.stdout), string(receipt.stderr, "actual stderr", true), build, manifest);
}
export function validateBuildPreflightEvidence(input: unknown, manifest: Manifest, manifestHash: string, binaries: readonly BuildIdentity[]) {
  const row = record(input); fields(row, ["schema", "manifest_sha256", "processes"], "build preflight evidence");
  equal([row.schema, row.manifest_sha256], ["vize.l3-owner-build-preflight-evidence.v1", manifestHash], "preflight evidence binding");
  const processes = array(row.processes); requireThat(processes.length === 12, "all12 actual validation process receipts required");
  return validateCombinedReceipts(processes, manifest, binaries);
}
export function validateCombinedReceipts(processes: Iterable<unknown>, manifest: Manifest, binaries: readonly BuildIdentity[]) {
  unique(binaries.map((item) => item.id), "actual ELF identities");
  requireThat(manifest.builds.length === 12 && binaries.length === 12, "all12 native/instruction-feature builds required");
  const complete: Row[] = [], wires = new Map<string, string>(), work = new Map<string, string>(), iterator = processes[Symbol.iterator]();
  for (const [index, build] of manifest.builds.entries()) {
    const next = iterator.next(); requireThat(!next.done, "all12 actual validation processes required"); const rows = receiptRows(next.value, build, index, manifest, binaries);
    for (const cell of rows) {
      const priorWire = wires.get(cell.id); requireThat(priorWire === undefined || priorWire === cell.wire_sha256, `${cell.id}: actual full wire differs across source/feature binaries`); wires.set(cell.id, cell.wire_sha256);
      const key = `${cell.source}/${cell.id}`, priorWork = work.get(key); requireThat(priorWork === undefined || priorWork === cell.stable_work_sha256, `${key}: native/instruction-feature work divergence`); work.set(key, cell.stable_work_sha256);
    }
    complete.push(...rows);
  }
  requireThat(iterator.next().done === true, "extra actual validation process");
  requireThat(complete.length === 328 && wires.size === 82 && work.size === 164, "328 actual rows,82 full wires and164 source work witnesses required");
  const holds = manifest.cells.filter((cell) => cell.acceptance === "observational-hold").map((cell) => ({ id: cell.id, reason: cell.acceptance_hold_reason }));
  return { schema: "vize.l3-owner-build-preflight-validation.v1", closure_evidence: false, performance_evidence: false,
    measurement_windows: 0, build_count: 12, validation_process_count: 12, validation_rows: 328, unique_cells: 82, source_work_witnesses: 164,
    host_scope_holds: holds, scope: "optimized build and actual public-request correctness only; no wall-time/allocation/Ir/Valgrind or no-regression performance credit", wires: [...wires].map(([id, wire_sha256]) => ({ id, wire_sha256 })) };
}
export function validateLane(packet: "D" | "S" | "Q", side: "B" | "C", receipts: readonly unknown[], manifest: Manifest, binaries: readonly BuildIdentity[]) {
  const builds = manifest.builds.filter((build) => build.packet === packet && build.side === side), wires = new Map<string, string>(), work = new Map<string, string>();
  requireThat(builds.length === 2 && receipts.length === 2 && binaries.length === 2 && builds.filter((build) => build.instrumented).length === 1, "lane requires exactly native plus instruction-feature recipe");
  let count = 0;
  for (const [index, build] of builds.entries()) for (const row of receiptRows(receipts[index], build, manifest.builds.findIndex((entry) => entry.id === build.id), manifest, binaries)) {
    const old = wires.get(row.id), prior = work.get(row.id); requireThat(old === undefined || old === row.wire_sha256, "lane native/instruction full wire mismatch"); requireThat(prior === undefined || prior === row.stable_work_sha256, "lane native/instruction genuine work mismatch");
    wires.set(row.id, row.wire_sha256); work.set(row.id, row.stable_work_sha256); count++;
  }
  const cells = manifest.cells.filter((cell) => cell.packet === packet); requireThat(count === 2 * cells.length && wires.size === cells.length, "lane declared cell census incomplete");
  return { schema: "vize.l3-owner-build-preflight-lane-validation.v1", packet, side, partial_only: true, performance_evidence: false, measurement_windows: 0, build_count: 2, validation_rows: count, unique_cells: cells.length,
    host_scope_holds: cells.filter((cell) => cell.acceptance === "observational-hold").map((cell) => ({ id: cell.id, reason: cell.acceptance_hold_reason })) };
}
