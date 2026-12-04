// Pure schema/statistics only. No processes, files, network or product observations.
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export type Mode = "validate" | "time" | "observe" | "instruction";
type Kind = "BC" | "AA" | "alloc" | "Ir";
type Side = "B" | "C";
export interface Task { id: string; kind: Kind; replicate: number; role: "B" | "C" | "A1" | "A2"; side: Side; mode: Mode }
export interface Work { provenance: string; actual_replay_read_calls: number; group_entries: number; group_exits: number; pass_entries: number; pass_exits: number }
export interface Cell { id: string; mode: Mode; window: string; repetitions: number; public_read_calls_per_request: number; elapsed_ns: number | null; alloc_calls: number | null; peak_bytes_over_start: number | null; live_bytes_over_start: number | null; instruction_id: string | null; fingerprint_hex: string; work: Work; wire_source: string }
export interface Response { mode: Mode; cells: readonly Cell[] }
export interface Observation { task_id: string; stdout: string; ir?: unknown }
const SCHEMA = "vize.resident-static-ab.v2";
export const WALL_REQUESTS = 4096;
const SCENES = ["fresh-document", "same-arc", "equal-arc-roundtrip", "prefix-roundtrip", "body-roundtrip", "damaged-roundtrip", "lifecycle"];
const CALLS = [1, 1, 2, 2, 2, 2, 5], GROUPS = [1, 0, 0, 0, 2, 2, 3];
export const DESCRIPTORS = Object.freeze(["small", "width64"].flatMap((fixture) => SCENES.map((scene, index) => {
  const calls = CALLS[index], groups = GROUPS[index];
  if (calls === undefined || groups === undefined) throw new Error("missing descriptor");
  return Object.freeze({ id: `${fixture}/${scene}`, instruction_id: `resident_static_${fixture}_${scene.replaceAll("-", "_")}`, calls, groups });
})));
export const WALL_BATCH = Object.freeze({
  kind: "source-derived-fixed-loop-totals",
  measured_internal_pass_counters: false,
  window: "whole-request-with-returned-report-drop",
  scale_from_previous256: 16,
  rows: DESCRIPTORS.map((descriptor) => ({
    id: descriptor.id, requests: WALL_REQUESTS, public_reads: WALL_REQUESTS * descriptor.calls,
    total_reports_consumed_and_dropped: WALL_REQUESTS * descriptor.calls,
    final_reply_drops: WALL_REQUESTS, intermediate_reply_drops: WALL_REQUESTS * (descriptor.calls - 1),
    previous256: { requests: 256, public_reads: 256 * descriptor.calls, total_reports_consumed_and_dropped: 256 * descriptor.calls, final_reply_drops: 256, intermediate_reply_drops: 256 * (descriptor.calls - 1) },
  })),
});
const CELL_KEYS = ["schema", "type", "id", "mode", "window", "repetitions", "public_read_calls_per_request", "elapsed_ns", "alloc_calls", "peak_bytes_over_start", "live_bytes_over_start", "instruction_id", "fingerprint_hex", "work", "wire_source"];
const WORK_KEYS = ["provenance", "actual_replay_read_calls", "group_entries", "group_exits", "pass_entries", "pass_exits"];
function fail(message: string): never { throw new Error(message); }
function same(a: unknown, b: unknown, label: string): void { if (JSON.stringify(a) !== JSON.stringify(b)) fail(label + ": unexpected value"); }
function isObject(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function object(value: unknown, keys: readonly string[], label: string): Record<string, unknown> {
  if (!isObject(value)) fail(label + ": expected object");
  same(Object.keys(value).sort(), [...keys].sort(), label + " keys"); return value;
}
function integer(value: unknown, label: string, signed = false): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || (!signed && value < 0)) fail(label + ": invalid safe integer"); return value;
}
function json(text: string): unknown { const value: unknown = JSON.parse(text); return value; }
function metric(value: unknown, enabled: boolean, label: string, signed = false): number | null {
  if (!enabled) { same(value, null, label); return null; } return integer(value, label, signed);
}
export function parseResponse(stdout: string, mode: Mode): Response {
  if (!["validate", "time", "observe", "instruction"].includes(mode)) fail("unlisted response mode");
  const lines = stdout.trimEnd().split(/\r?\n/);
  if (lines.length !== 15 || lines.some((line) => line.length === 0)) fail("expected exactly one header and fourteen cells");
  const header = object(json(lines[0] ?? ""), ["schema", "type", "mode", "allocator", "cells", "time_repetitions", "measurement_windows"], "header");
  same(header, { schema: SCHEMA, type: "process", mode, allocator: "CountingAllocator<System>", cells: 14, time_repetitions: WALL_REQUESTS, measurement_windows: mode === "validate" ? 0 : 14 }, "header");
  const cells = DESCRIPTORS.map((descriptor, index): Cell => {
    const row = object(json(lines[index + 1] ?? ""), CELL_KEYS, descriptor.id);
    const window = mode === "validate" ? "none" : mode === "time" ? "whole-request-with-returned-report-drop" : "whole-request-return";
    const repetitions = mode === "time" ? WALL_REQUESTS : 1;
    const wire_source = mode === "time" ? "post-batch-return-and-observer-replay" : "returned-report-and-observer-replay";
    for (const [key, value] of Object.entries({ schema: SCHEMA, type: "cell", id: descriptor.id, mode, window, repetitions, public_read_calls_per_request: descriptor.calls, wire_source })) same(row[key], value, descriptor.id + "." + key);
    const instruction_id = mode === "instruction" ? descriptor.instruction_id : null;
    same(row.instruction_id, instruction_id, descriptor.id + " instruction id");
    const hex = row.fingerprint_hex;
    if (typeof hex !== "string" || !/^(?:[0-9a-f]{2})+$/.test(hex)) fail("invalid complete lowercase hex wire");
    const bytes = Buffer.from(hex, "hex"), decoded = bytes.toString("utf8");
    if (!Buffer.from(decoded).equals(bytes) || !decoded.startsWith('(["(TemplateReport {') || !decoded.endsWith("])")) fail("invalid lossless Debug wire");
    const rawWork = object(row.work, WORK_KEYS, descriptor.id + " work");
    const work: Work = { provenance: "separate-untimed-public-PassObserver-replay", actual_replay_read_calls: descriptor.calls, group_entries: descriptor.groups, group_exits: descriptor.groups, pass_entries: 2 * descriptor.groups, pass_exits: 2 * descriptor.groups };
    for (const [key, value] of Object.entries(work)) same(rawWork[key], value, descriptor.id + " work." + key);
    const elapsed_ns = metric(row.elapsed_ns, mode === "time", "elapsed_ns");
    if (elapsed_ns === 0) fail("time must be positive");
    return { id: descriptor.id, mode, window, repetitions, public_read_calls_per_request: descriptor.calls, elapsed_ns, alloc_calls: metric(row.alloc_calls, mode === "observe", "alloc_calls"), peak_bytes_over_start: metric(row.peak_bytes_over_start, mode === "observe", "peak_bytes_over_start"), live_bytes_over_start: metric(row.live_bytes_over_start, mode === "observe", "live_bytes_over_start", true), instruction_id, fingerprint_hex: hex, work, wire_source };
  });
  return { mode, cells };
}
export function schedule(): Task[] {
  const result: Task[] = [];
  const add = (kind: Kind, replicate: number, role: Task["role"], side: Side, mode: Mode) => result.push({ id: `${kind}-${replicate}-${role}`, kind, replicate, role, side, mode });
  for (let pair = 1; pair <= 31; pair++) for (const side of pair % 2 ? ["B", "C"] : ["C", "B"]) {
    if (side !== "B" && side !== "C") fail("invalid fixed side"); add("BC", pair, side, side, "time");
  }
  for (let pair = 1; pair <= 31; pair++) for (const role of pair % 2 ? ["A1", "A2"] : ["A2", "A1"]) {
    if (role !== "A1" && role !== "A2") fail("invalid fixed role"); add("AA", pair, role, "B", "time");
  }
  for (const kind of ["alloc", "Ir"]) for (let replicate = 1; replicate <= 3; replicate++) for (const side of ["B", "C"]) {
    if ((kind !== "alloc" && kind !== "Ir") || (side !== "B" && side !== "C")) fail("invalid fixed probe");
    add(kind, replicate, side, side, kind === "alloc" ? "observe" : "instruction");
  }
  return result;
}
export function measurementSchedule(option: unknown): Task[] {
  if (option === "full") return schedule();
  if (option === "--instructions-only") return schedule().filter((task) => task.kind === "Ir");
  fail("only the full schedule or explicit --instructions-only diagnostic is admitted");
}
/** Complete Ir observations only; this never grants performance acceptance. */
export function instructionDiagnostic(observations: readonly Observation[]) {
  const tasks = measurementSchedule("--instructions-only");
  if (tasks.length !== 6 || observations.length !== tasks.length) fail("expected exactly six diagnostic Ir processes");
  const actual = tasks.map((task, index) => {
    const observation = observations[index]; if (!observation) fail("missing diagnostic process");
    same(observation.task_id, task.id, "exact diagnostic process order");
    return { task, response: parseResponse(observation.stdout, "instruction"), ir: counts(observation.ir) };
  });
  const first = actual[0]; if (!first) fail("missing diagnostic reference");
  const rows = DESCRIPTORS.map((descriptor, index) => {
    const reference = first.response.cells[index]; if (!reference) fail("missing diagnostic reference cell");
    for (const observation of actual) {
      const row = observation.response.cells[index]; if (!row) fail("missing diagnostic cell");
      same(row.fingerprint_hex, reference.fingerprint_hex, "complete diagnostic wire must match");
      same(row.work, reference.work, "complete diagnostic work must match");
    }
    const values = (side: Side) => actual.filter((row) => row.task.side === side).map((row) => {
      const value = row.ir[descriptor.instruction_id]; if (value === undefined) fail("missing diagnostic Ir count"); return value;
    });
    const Ir_B = values("B"), Ir_C = values("C");
    if (Ir_B.length !== 3 || Ir_C.length !== 3) fail("three actual Ir repeats per side required");
    return { id: descriptor.id, fingerprint_hex: reference.fingerprint_hex, work: reference.work, Ir_B, Ir_C, repeated_B_equal: new Set(Ir_B).size === 1, repeated_C_equal: new Set(Ir_C).size === 1 };
  });
  return { schema: "vize.resident-instruction-diagnostic.v1", scope: "six-Ir-processes-fourteen-public-resident-cells", status: "diagnostic-only", acceptance: false, wall_processes: 0, allocation_processes: 0, instruction_processes: 6, rows };
}
function counts(value: unknown): Record<string, number> {
  const row = object(value, DESCRIPTORS.map((descriptor) => descriptor.instruction_id), "Ir counts"), result: Record<string, number> = {};
  for (const descriptor of DESCRIPTORS) { const value = integer(row[descriptor.instruction_id], "Ir"); if (value === 0) fail("Ir must be positive"); result[descriptor.instruction_id] = value; }
  return result;
}
function choose(n: number, k: number): number { let result = 1; for (let i = 1; i <= k; i++) result = result * (n - i + 1) / i; return result; }
export const WALL_TAIL = Array.from({ length: 7 }, (_, i) => choose(31, 25 + i)).reduce((a, b) => a + b, 0) / 2 ** 31;
export const ASSUMPTIONS = Object.freeze([
  "Each wall pair uses independent fresh processes, a stable workload/host distribution and a fixed common guest path; alternating order does not prove stationarity.",
  "The 31 paired ratios for each cell are independent with a stable median; no cross-cell independence is needed for the union bound.",
  "All fixed pairs and probes are retained; no retries, omissions, outlier deletion, timing offsets or AA subtraction are allowed.",
  "AA bracketing is a diagnostic stability condition, not a correction or proof that the host is isolated.",
]);
export function evaluate(observations: readonly Observation[]) {
  const tasks = schedule(), actual = new Map<string, { response: Response; ir: Record<string, number> | null }>();
  if (observations.length !== 136) fail("expected all 136 independent process responses");
  for (let index = 0; index < tasks.length; index++) {
    const task = tasks[index], observation = observations[index];
    if (!task || !observation) fail("missing fixed process");
    same(observation.task_id, task.id, "serialized schedule order");
    const response = parseResponse(observation.stdout, task.mode);
    if (task.kind !== "Ir" && observation.ir !== undefined) fail("unexpected Ir outside instruction process");
    actual.set(task.id, { response, ir: task.kind === "Ir" ? counts(observation.ir) : null });
  }
  const holds: string[] = [];
  const cell = (task: string, index: number): Cell => { const value = actual.get(task)?.response.cells[index]; if (!value) fail("missing actual cell"); return value; };
  const elapsed = (task: string, index: number): number => { const value = cell(task, index).elapsed_ns; if (value === null) fail("missing elapsed time"); return value; };
  const instruction = (task: string, id: string): number => { const value = actual.get(task)?.ir?.[id]; if (value === undefined) fail("missing actual Ir"); return value; };
  const rows = DESCRIPTORS.map((descriptor, index) => {
    const reference = cell("BC-1-B", index);
    for (const task of tasks) { const row = cell(task.id, index); if (row.fingerprint_hex !== reference.fingerprint_hex || JSON.stringify(row.work) !== JSON.stringify(reference.work)) holds.push(`${descriptor.id}: semantic/work mismatch in ${task.id}`); }
    const bc = Array.from({ length: 31 }, (_, i) => elapsed(`BC-${i + 1}-C`, index) / elapsed(`BC-${i + 1}-B`, index)).sort((a, b) => a - b);
    const aa = Array.from({ length: 31 }, (_, i) => elapsed(`AA-${i + 1}-A2`, index) / elapsed(`AA-${i + 1}-A1`, index)).sort((a, b) => a - b);
    const upper = bc[24], lowerAA = aa[5], upperAA = aa[25];
    if (upper === undefined || lowerAA === undefined || upperAA === undefined) fail("missing fixed order statistics");
    if (upper > 1) holds.push(`${descriptor.id}: wall upper order25/31 exceeds 1`);
    if (lowerAA > 1 || upperAA < 1) holds.push(`${descriptor.id}: AA order6/26 does not bracket 1`);
    const allocation = (side: Side) => Array.from({ length: 3 }, (_, i) => { const row = cell(`alloc-${i + 1}-${side}`, index); return [row.alloc_calls, row.peak_bytes_over_start, row.live_bytes_over_start]; });
    const before = allocation("B"), after = allocation("C");
    if (before.some((value) => JSON.stringify(value) !== JSON.stringify(before[0]))) holds.push(`${descriptor.id}: B allocation probes differ`);
    if (after.some((value) => JSON.stringify(value) !== JSON.stringify(after[0]))) holds.push(`${descriptor.id}: C allocation probes differ`);
    const baselineAllocation = before[0], candidateAllocation = after[0];
    if (!baselineAllocation || !candidateAllocation) fail("missing allocation probe");
    for (let metric = 0; metric < 3; metric++) { const b = baselineAllocation[metric], c = candidateAllocation[metric]; if (b === null || b === undefined || c === null || c === undefined) fail("missing actual allocation counter"); if (c > b) holds.push(`${descriptor.id}: allocation counter${metric} increased`); }
    const irB = Array.from({ length: 3 }, (_, i) => instruction(`Ir-${i + 1}-B`, descriptor.instruction_id)), irC = Array.from({ length: 3 }, (_, i) => instruction(`Ir-${i + 1}-C`, descriptor.instruction_id));
    if (new Set(irB).size !== 1 || new Set(irC).size !== 1) holds.push(`${descriptor.id}: repeated Ir probes differ`);
    if (irB[0] === undefined || irC[0] === undefined) fail("missing actual Ir probe");
    if (irC[0] > irB[0]) holds.push(`${descriptor.id}: Ir increased`);
    return { id: descriptor.id, fingerprint_hex: reference.fingerprint_hex, work: reference.work, wall_ratios_sorted: bc, wall_upper_order25: upper, aa_ratios_sorted: aa, aa_lower_order6: lowerAA, aa_upper_order26: upperAA, allocation_B: before, allocation_C: after, Ir_B: irB, Ir_C: irC };
  });
  return { schema: "vize.resident-static-performance.v1", scope: "14-public-resident-cells-fixed4096-batch-throughput-only", status: holds.length ? "hold" : "pass", holds, rows, assumptions: ASSUMPTIONS, statistics: { pairs: 31, cells: 14, one_sided_tail: WALL_TAIL, family_error_upper_bound: 14 * WALL_TAIL, simultaneous_coverage_lower_bound: 1 - 14 * WALL_TAIL, required_coverage: 0.95, inference: "median of paired C/B fixed4096-request whole-batch wall ratios; order25/31 upper bound; union bound across all14 cells" } };
}

export function parseCallgrind(dumps: readonly string[], stderr: string): Record<string, number> {
  if (dumps.length !== 15) fail("expected fourteen named dumps and exactly one zero termination dump");
  const result: Record<string, number> = {}; let terminations = 0;
  for (const dump of dumps) {
    if (/(?:c?fn=).*__(?:memcmp|memcpy|memmove|mempcpy|memchr|memrchr|strlen|strnlen|strcmp|strncmp)_(?:avx|evex|ssse3|sse4|erms|sse2_\w*erms)/.test(dump)) fail("hardware-dispatched libc in Callgrind");
    const one = (key: string): string => { const matches = [...dump.matchAll(new RegExp(`^${key}:\\s*(.*)$`, "gm"))]; if (matches.length !== 1) fail("duplicate/missing Callgrind " + key); const value = matches[0]?.[1]; if (value === undefined) fail("missing Callgrind value"); return value.trim(); };
    same(one("version"), "1", "Callgrind version"); same(one("events"), "Ir", "Callgrind events");
    const raw = one("totals"); if (!/^\d+$/.test(raw)) fail("invalid Ir total"); const total = integer(Number(raw), "Ir total"), trigger = one("desc: Trigger");
    if (trigger === "Program termination") { if (total !== 0) fail("instructions outside windows"); terminations++; continue; }
    if (!trigger.startsWith("Client Request: ")) fail("unexpected Callgrind trigger"); const id = trigger.slice("Client Request: ".length);
    if (!DESCRIPTORS.some((descriptor) => descriptor.instruction_id === id) || id in result || total === 0) fail("unknown/duplicate/zero named Ir"); result[id] = total;
  }
  if (terminations !== 1) fail("expected exactly one termination dump"); counts(result);
  const markers = stderr.split(/\r?\n/).filter((line) => line.startsWith("VIZE_INSTRUCTION_"));
  const allocator = markers.filter((line) => line.startsWith("VIZE_INSTRUCTION_ALLOCATOR "));
  if (allocator.length !== 1) fail("missing/duplicate actual allocator marker");
  same(json((allocator[0] ?? "").slice("VIZE_INSTRUCTION_ALLOCATOR ".length)), { preinitialized_bytes: 67108864 }, "allocator initialization");
  const identities = markers.filter((line) => line.startsWith("VIZE_INSTRUCTION_BENCH "));
  if (identities.length !== 14 || markers.length !== 15) fail("missing/extra instruction markers");
  for (let index = 0; index < 14; index++) { const descriptor = DESCRIPTORS[index]; if (!descriptor) fail("missing descriptor"); const row = object(json((identities[index] ?? "").slice("VIZE_INSTRUCTION_BENCH ".length)), ["bench_id", "fixture", "window"], "instruction identity"); for (const [key, value] of Object.entries({ bench_id: descriptor.instruction_id, fixture: descriptor.id, window: "whole-request-return" })) same(row[key], value, "instruction identity " + key); }
  return result;
}

function synthetic(mode: Mode, side: Side): string {
  const header = { schema: SCHEMA, type: "process", mode, allocator: "CountingAllocator<System>", cells: 14, time_repetitions: WALL_REQUESTS, measurement_windows: mode === "validate" ? 0 : 14 };
  const rows = DESCRIPTORS.map((d) => ({ schema: SCHEMA, type: "cell", id: d.id, mode, window: mode === "validate" ? "none" : mode === "time" ? "whole-request-with-returned-report-drop" : "whole-request-return", repetitions: mode === "time" ? WALL_REQUESTS : 1, public_read_calls_per_request: d.calls, elapsed_ns: mode === "time" ? side === "B" ? 100 : 99 : null, alloc_calls: mode === "observe" ? side === "B" ? 10 : 9 : null, peak_bytes_over_start: mode === "observe" ? side === "B" ? 100 : 90 : null, live_bytes_over_start: mode === "observe" ? side === "B" ? -1 : -2 : null, instruction_id: mode === "instruction" ? d.instruction_id : null, fingerprint_hex: Buffer.from(`(["(TemplateReport { synthetic: ${d.id} })"], [])`).toString("hex"), work: { provenance: "separate-untimed-public-PassObserver-replay", actual_replay_read_calls: d.calls, group_entries: d.groups, group_exits: d.groups, pass_entries: 2 * d.groups, pass_exits: 2 * d.groups }, wire_source: mode === "time" ? "post-batch-return-and-observer-replay" : "returned-report-and-observer-replay" }));
  return [header, ...rows].map((row) => JSON.stringify(row)).join("\n");
}
export function selfTest(): void {
  let controls = 0; const test = (body: () => void) => { body(); controls++; };
  for (const mode of ["validate", "time", "observe", "instruction"]) { if (mode !== "validate" && mode !== "time" && mode !== "observe" && mode !== "instruction") fail("mode"); test(() => same(parseResponse(synthetic(mode, "B"), mode).cells.length, 14, "mode positive")); }
  const observations: Observation[] = schedule().map((task) => task.kind === "Ir" ? { task_id: task.id, stdout: synthetic(task.mode, task.side), ir: Object.fromEntries(DESCRIPTORS.map((d) => [d.instruction_id, task.side === "B" ? 1000 : 990])) } : { task_id: task.id, stdout: synthetic(task.mode, task.side) });
  test(() => { same(evaluate(observations).status, "pass", "synthetic complete"); assert.ok(1 - 14 * WALL_TAIL > 0.95); });
  test(() => assert.throws(() => parseResponse(synthetic("validate", "B").replace('"alloc_calls":null', '"alloc_calls":0'), "validate")));
  const changed = (id: string, transform: (text: string) => string) => observations.map((row) => row.task_id === id ? { ...row, stdout: transform(row.stdout) } : row);
  test(() => same(evaluate(changed("BC-1-C", (s) => s.replace("73796e746865746963", "73796e746865746964"))).status, "hold", "semantic mismatch"));
  test(() => same(evaluate(observations.map((row) => row.task_id.startsWith("BC-") && row.task_id.endsWith("-C") ? { ...row, stdout: row.stdout.replaceAll('"elapsed_ns":99', '"elapsed_ns":101') } : row)).status, "hold", "wall regression"));
  test(() => same(evaluate(observations.map((row) => row.task_id.startsWith("AA-") && row.task_id.endsWith("-A2") ? { ...row, stdout: row.stdout.replaceAll('"elapsed_ns":100', '"elapsed_ns":101') } : row)).status, "hold", "AA instability"));
  test(() => same(evaluate(changed("alloc-2-C", (s) => s.replace('"alloc_calls":9', '"alloc_calls":8'))).status, "hold", "allocation variation"));
  test(() => same(evaluate(observations.map((row) => row.task_id === "Ir-2-C" ? { ...row, ir: Object.fromEntries(DESCRIPTORS.map((d) => [d.instruction_id, 989])) } : row)).status, "hold", "Ir variation"));
  const dump = (id: string, total: number) => `version: 1\nevents: Ir\ntotals: ${total}\ndesc: Trigger: ${id}\n`;
  const dumps = [...DESCRIPTORS.map((d) => dump("Client Request: " + d.instruction_id, 1000)), dump("Program termination", 0)];
  const stderr = ["VIZE_INSTRUCTION_ALLOCATOR " + JSON.stringify({ preinitialized_bytes: 67108864 }), ...DESCRIPTORS.map((d) => "VIZE_INSTRUCTION_BENCH " + JSON.stringify({ bench_id: d.instruction_id, fixture: d.id, window: "whole-request-return" }))].join("\n");
  test(() => same(Object.keys(parseCallgrind(dumps, stderr)).length, 14, "Callgrind positive"));
  test(() => assert.throws(() => parseCallgrind([...dumps.slice(0, -1), dump("Program termination", 1)], stderr)));
  test(() => assert.throws(() => parseCallgrind(dumps.map((s, i) => i === 0 ? s + "fn=__memcpy_avx_unaligned\n" : s), stderr)));
  test(() => assert.throws(() => parseCallgrind([...dumps.slice(0, -1), dumps[0] ?? ""], stderr)));
  test(() => assert.throws(() => evaluate(observations.slice(1))));
  const diagnostic = observations.filter((row) => row.task_id.startsWith("Ir-"));
  test(() => {
    const result = instructionDiagnostic(diagnostic);
    same(result.acceptance, false, "diagnostic cannot grant acceptance"); same(result.rows.length, 14, "all diagnostic cells");
    same(measurementSchedule("--instructions-only").map((row) => row.id), ["Ir-1-B", "Ir-1-C", "Ir-2-B", "Ir-2-C", "Ir-3-B", "Ir-3-C"], "exact six diagnostic tasks");
    same(measurementSchedule("full"), schedule(), "full schedule is unchanged");
  });
  test(() => assert.throws(() => instructionDiagnostic(diagnostic.slice(1))));
  test(() => assert.throws(() => instructionDiagnostic([...diagnostic].reverse())));
  test(() => assert.throws(() => instructionDiagnostic([...diagnostic, ...diagnostic.slice(0, 1)])));
  test(() => assert.throws(() => measurementSchedule("--time-only")));
  test(() => assert.throws(() => instructionDiagnostic(diagnostic.map((row, index) => index === 1 ? { ...row, stdout: row.stdout.replace("73796e746865746963", "73796e746865746964") } : row))));
  test(() => assert.throws(() => instructionDiagnostic(diagnostic.map((row, index) => index === 1 ? { ...row, ir: Object.fromEntries(DESCRIPTORS.map((d) => [d.instruction_id, 0])) } : row))));
  test(() => assert.throws(() => instructionDiagnostic(diagnostic.map((row, index) => index === 1 ? { ...row, stdout: synthetic("time", "C") } : row))));
  test(() => assert.throws(() => instructionDiagnostic(diagnostic.map((row, index) => index === 1 ? { ...row, stdout: row.stdout.replace('"group_entries":1', '"group_entries":2') } : row))));
  test(() => { for (const mode of ["validate", "time", "observe", "instruction"]) {
    if (mode !== "validate" && mode !== "time" && mode !== "observe" && mode !== "instruction") fail("mode");
    assert.throws(() => parseResponse(synthetic(mode, "B").replaceAll("vize.resident-static-ab.v2", "vize.resident-static-ab.v1"), mode));
  } });
  test(() => { for (const mode of ["validate", "time", "observe", "instruction"]) {
    if (mode !== "validate" && mode !== "time" && mode !== "observe" && mode !== "instruction") fail("mode");
    assert.throws(() => parseResponse(synthetic(mode, "B").replace('"time_repetitions":4096', '"time_repetitions":256'), mode));
  } });
  test(() => assert.throws(() => parseResponse(synthetic("time", "B").replace('"repetitions":4096', '"repetitions":256'), "time")));
  console.log(`resident performance schema: ${controls} pure controls passed; no product observations`);
}
if (import.meta.url === pathToFileURL(realpathSync(resolve(process.argv[1] ?? ""))).href) {
  same(process.argv.slice(2), ["--self-test"], "usage: node this.mts --self-test"); selfTest();
}
