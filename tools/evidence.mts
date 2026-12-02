/** Validate all 408 raw receipts. No launches, filesystem operations, offsets or inferred samples. */
import { array, canonical, equal, fields, get, hash, integer, parse, record, relativePath, requireThat, sha256, signedInteger, string, unique } from "./guards.mts";
import { completion } from "./cargo.mts";
import { ALLOCATOR, BASELINE, CANDIDATE, GUEST_CWD, INVOCATIONS, MAX_SINGLE_DUMP_BYTES, PACKETS, SCHEDULE, SCHEDULE_SHA256, guestArgv, guestEnvironment, side } from "./plan.mts";
import type { Invocation, Label, Mode, Packet } from "./plan.mts";
import type { Cell, Manifest } from "./manifest.mts";
import { validateAssertions, validateShape } from "./manifest.mts";
import { pairedStats } from "./statistics.mts";
import { validateIdentityReceipt } from "./identity.mts";

export interface DumpReference { path: string; bytes: number; sha256: string }
export interface ExistingParsers {
  parseCallgrind: (text: string) => unknown; parseIdentities: (stderr: string) => unknown;
  readDump?: (reference: DumpReference) => unknown;
}
export interface BinaryIdentity { id: string; sha256: string; bytes: number }
interface Sample { id: string; wire: string; work: string; elapsed: number | null; allocations: { calls: number; peak: number; live: number } | null; instruction_id: string | null }
interface Process { invocation: Invocation; samples: Sample[]; ir: Map<string, number> }
const SCHEMA = "vize.l3-owner-perf.v1";
export function instructionId(packet: Packet, id: string): string { return `l3_owner_${packet.toLowerCase()}_${id.replaceAll(/[^a-z0-9]/gu, "_")}_s0`; }
function hashed(value: unknown, claimed: unknown, where: string): string {
  const encoded = canonical(value); requireThat(hash(claimed, `${where} hash`) === sha256(encoded), `${where}: complete canonical hash differs`); return encoded;
}
function samples(stdout: string, invocation: Invocation, manifest: Manifest): Sample[] {
  requireThat(stdout.endsWith("\n"), "complete stdout JSONL final newline required");
  const lines = stdout.slice(0, -1).split("\n"), cells = manifest.cells.filter((cell) => cell.packet === invocation.packet);
  requireThat(lines.length === 1 + cells.length * 2 && lines.every((line) => line.length > 0), `${invocation.packet}: exact process+case/sample count required`);
  const header = record(parse(get(lines, 0, "process header")));
  fields(header, ["schema", "type", "mode", "allocator", "packet", "cells_count", "instrumented"], "process header");
  equal(header, { schema: SCHEMA, type: "process", mode: invocation.mode, allocator: ALLOCATOR, packet: invocation.packet,
    cells_count: cells.length, instrumented: invocation.mode === "instruction" }, "process contract");
  return cells.map((cell, index) => {
    const descriptor = record(parse(get(lines, 1 + index * 2, "case"))), sample = record(parse(get(lines, 2 + index * 2, "sample")));
    fields(descriptor, ["schema", "type", "packet", "cell_id", "input", "input_sha256", "options", "options_sha256", "work", "work_sha256"], "case envelope");
    fields(sample, ["schema", "type", "packet", "cell_id", "ordinal", "repetitions", "mode", "wire", "wire_sha256", "metric"], "sample envelope");
    equal([descriptor.schema, descriptor.type, descriptor.packet, descriptor.cell_id], [SCHEMA, "case", cell.packet, cell.id], "case identity/order");
    equal([sample.schema, sample.type, sample.packet, sample.cell_id, sample.ordinal, sample.repetitions, sample.mode],
      [SCHEMA, "sample", cell.packet, cell.id, 0, invocation.mode === "time" ? cell.repetitions : 1, invocation.mode], "sample identity/repetitions");
    hashed(descriptor.input, descriptor.input_sha256, "input"); equal(descriptor.input, cell.input, "frozen complete input");
    hashed(descriptor.options, descriptor.options_sha256, "options"); equal(descriptor.options, cell.options, "frozen complete options");
    const source = side(invocation.label); hashed(descriptor.work, descriptor.work_sha256, "work");
    validateShape(descriptor.work, cell.work_shape[source], `${cell.id} ${source} work`);
    validateAssertions(descriptor.work, cell.work_assertions[source], `${cell.id} ${source} genuine work`);
    const workWrapper = record(descriptor.work); fields(workWrapper, ["stable", "identity_receipt"], "complete work wrapper");
    validateIdentityReceipt(workWrapper.identity_receipt, cell.identity_contract);
    const work = canonical(workWrapper.stable);
    const wire = hashed(sample.wire, sample.wire_sha256, "full wire"); validateShape(sample.wire, cell.wire_shape, `${cell.id} full wire`);
    const metric = record(sample.metric, "metric");
    let elapsed: number | null = null, allocations: Sample["allocations"] = null, instruction_id: string | null = null;
    if (invocation.mode === "time") {
      fields(metric, ["window", "elapsed_ns"], "time metric"); equal(metric.window, `${cell.window}-with-drop`, "time destruction window"); elapsed = integer(metric.elapsed_ns, "elapsed_ns", 1);
    } else if (invocation.mode === "observe") {
      fields(metric, ["window", "alloc_calls", "peak_bytes_over_start", "live_bytes_over_start"], "allocation metric"); equal(metric.window, `${cell.window}-return`, "allocation window");
      allocations = { calls: integer(metric.alloc_calls, "real allocation calls"), peak: integer(metric.peak_bytes_over_start, "real peak"), live: signedInteger(metric.live_bytes_over_start, "real retained live byte delta") };
      requireThat(allocations.peak >= allocations.live, "peak below retained live bytes");
    } else {
      fields(metric, ["window", "id"], "instruction metric"); equal(metric.window, `${cell.window}-return`, "instruction window");
      instruction_id = instructionId(cell.packet, cell.id); equal(metric.id, instruction_id, "instruction identity");
    }
    // Raw full values remain in the physical receipt; retain only their complete hashes here.
    return { id: cell.id, wire: sha256(wire), work: sha256(work), elapsed, allocations, instruction_id };
  });
}
function instructionCounts(stderr: string, dumpsValue: unknown, cells: readonly Cell[], parsers: ExistingParsers): Map<string, number> {
  const markers = stderr.split("\n").filter((line) => line.startsWith("VIZE_INSTRUCTION_ALLOCATOR "));
  requireThat(markers.length === 1, "one real 64MiB allocator preinitialization marker required");
  equal(parse(get(markers, 0, "preinit marker").slice("VIZE_INSTRUCTION_ALLOCATOR ".length)), { preinitialized_bytes: 67108864 }, "actual preinitialization");
  const parsed: unknown = parsers.parseIdentities(stderr); requireThat(parsed instanceof Map, "actual identity parser must return a Map");
  const identities = new Map<string, string>(); const entries: Iterable<[unknown, unknown]> = parsed.entries();
  for (const [key, value] of entries) {
    const id = string(key), row = record(value); fields(row, ["bench_id", "fixture", "window"], "instruction identity");
    const cell = cells.find((item) => instructionId(item.packet, item.id) === id); requireThat(cell !== undefined, "unregistered instruction identity");
    equal([row.bench_id, row.window], [id, `${cell.window}-return`], "actual identity");
    requireThat(!identities.has(id), "duplicate identity"); identities.set(id, string(row.fixture));
  }
  requireThat(identities.size === cells.length, "all declared unique instrumented identities required");
  const names = new Set<string>(), counts = new Map<string, number>(); let terminations = 0;
  for (const raw of array(dumpsValue, "complete raw dump inventory")) {
    const dump = record(raw), name = string(dump.name); let text: string;
    if (dump.storage === "inline") {
      fields(dump, ["storage", "name", "sha256", "text"], "inline raw dump"); text = string(dump.text);
      requireThat(Buffer.byteLength(text) <= MAX_SINGLE_DUMP_BYTES, "inline single-dump decode cap exceeded");
    } else {
      equal(dump.storage, "indexed", "raw dump storage successor"); fields(dump, ["storage", "name", "sha256", "path", "bytes"], "indexed raw dump");
      const reference = { path: relativePath(dump.path, "raw dump receipt path"), bytes: integer(dump.bytes, "raw dump bytes", 1), sha256: hash(dump.sha256) };
      requireThat(reference.bytes <= MAX_SINGLE_DUMP_BYTES, "indexed single-dump decode cap exceeded; raw file retained");
      requireThat(typeof parsers.readDump === "function", "authenticated physical raw dump reader required");
      const loaded: unknown = parsers.readDump(reference); text = string(loaded, "physical raw dump UTF8");
      equal(Buffer.byteLength(text), reference.bytes, "complete raw dump byte length");
    }
    requireThat(/^active\.callgrind(?:\.[1-9]\d*)?$/u.test(name) && !names.has(name), "unknown/duplicate active dump filename"); names.add(name);
    equal(hash(dump.sha256), sha256(text), "physical raw dump hash");
    const decoded: unknown = parsers.parseCallgrind(text);
    if (decoded === null) { terminations++; continue; }
    const row = record(decoded); fields(row, ["bench_id", "instructions"], "actual parser result");
    const id = string(row.bench_id); requireThat(!counts.has(id), "duplicate named client dump"); counts.set(id, integer(row.instructions, "actual positive Ir", 1));
  }
  requireThat(terminations === 1 && counts.size === cells.length, "exact named client dumps plus exactly one zero-Ir termination dump required");
  for (const cell of cells) {
    const id = instructionId(cell.packet, cell.id);
    requireThat(counts.has(id) && identities.get(id) === cell.id, "raw dump/identity/cell reconciliation failed");
  }
  return counts;
}
function processReceipt(value: unknown, invocation: Invocation, manifest: Manifest, binaries: readonly BinaryIdentity[], cpu: number, parsers: ExistingParsers): Process {
  const row = record(value, "process receipt");
  // Refuse failure before interpreting any partial output as an accepted row.
  completion(row.status, `measurement ${invocation.packet}/${invocation.ordinal}`);
  equal(row.capture_refusal, null, "raw capture refusal");
  fields(row, ["packet", "mode", "label", "run", "ordinal", "launch_index", "build_id", "source_sha", "binary_sha256", "argv", "env", "cwd", "cpu", "pid", "started_ns", "finished_ns", "status", "capture_refusal", "stdout", "stderr", "dumps"], "process receipt");
  const build = manifest.builds.find((item) => item.packet === invocation.packet && item.side === side(invocation.label) && item.instrumented === (invocation.mode === "instruction"));
  requireThat(build !== undefined, "actual build recipe absent");
  const binary = binaries.find((item) => item.id === build.id); requireThat(binary !== undefined && binary.bytes > 0, "physical binary hash/bytes absent");
  equal([row.packet, row.mode, row.label, row.run, row.ordinal, row.source_sha, row.build_id, row.binary_sha256],
    [invocation.packet, invocation.mode, invocation.label, invocation.run, invocation.ordinal, side(invocation.label) === "B" ? BASELINE : CANDIDATE, build.id, binary.sha256], "actual process source/binary custody");
  equal([row.argv, row.env, row.cwd, row.cpu], [guestArgv(invocation.packet, invocation.mode), guestEnvironment(invocation.mode), GUEST_CWD, cpu], "fixed guest argv/env/cwd/cpu");
  equal(Object.keys(record(row.env)), Object.keys(guestEnvironment(invocation.mode)), "fixed guest environment insertion order");
  integer(row.pid, "actual PID", 1);
  const parsedSamples = samples(string(row.stdout, "full stdout"), invocation, manifest), stderr = string(row.stderr, "full stderr", true);
  const cells = manifest.cells.filter((cell) => cell.packet === invocation.packet);
  const ir = invocation.mode === "instruction" ? instructionCounts(stderr, row.dumps, cells, parsers) : new Map<string, number>();
  if (invocation.mode !== "instruction") equal(row.dumps, [], "no native instruction counters/dumps");
  return { invocation, samples: parsedSamples, ir };
}
export function validateEvidence(input: unknown, manifest: Manifest, manifestSha256: string, binaries: readonly BinaryIdentity[], cpu: number, parsers: ExistingParsers) {
  const row = record(input, "evidence"); fields(row, ["schema", "manifest_sha256", "schedule", "processes"], "evidence");
  const receipts = array(row.processes, "raw process receipts"); requireThat(receipts.length === 408, "408 raw receipts required (124time+6alloc+6Ir for each packet)");
  return validateReceiptStream({ schema: row.schema, manifest_sha256: row.manifest_sha256, schedule: row.schedule }, receipts, manifest, manifestSha256, binaries, cpu, parsers);
}
/** Pure lazy-input variant: the caller authenticates every raw file before yielding it. */
export function validateReceiptStream(input: unknown, receipts: Iterable<unknown>, manifest: Manifest, manifestSha256: string, binaries: readonly BinaryIdentity[], cpu: number, parsers: ExistingParsers) {
  const row = record(input, "evidence header"); fields(row, ["schema", "manifest_sha256", "schedule"], "evidence header");
  equal([row.schema, row.manifest_sha256, row.schedule], ["vize.l3-owner-perf-evidence.v2", manifestSha256, SCHEDULE], "frozen evidence methodology");
  unique(binaries.map((binary) => binary.id), "physical binary ids");
  requireThat(binaries.length === 12 && manifest.builds.every((build) => binaries.some((binary) => binary.id === build.id)), "12 actual binary identities required");
  const parsed: Process[] = [], iterator = receipts[Symbol.iterator](); let previousFinish = 0n;
  for (const [index, invocation] of INVOCATIONS.entries()) {
    const next = iterator.next(); requireThat(!next.done, "408 raw receipts required; missing process");
    const receipt = record(next.value); completion(receipt.status, "raw measurement completion");
    equal(receipt.launch_index, index, "serialized global launch order");
    const start = string(receipt.started_ns), finish = string(receipt.finished_ns);
    requireThat(/^\d+$/u.test(start) && /^\d+$/u.test(finish), "raw monotonic timestamp required");
    requireThat(BigInt(start) >= previousFinish && BigInt(finish) > BigInt(start), "overlapping or reversed process interval"); previousFinish = BigInt(finish);
    parsed.push(processReceipt(receipt, invocation, manifest, binaries, cpu, parsers));
  }
  requireThat(iterator.next().done === true, "408 raw receipts required; extra process");
  const fingerprints = new Map<string, string>(), replays = new Map<string, string>();
  for (const process of parsed) for (const sample of process.samples) {
    const old = fingerprints.get(sample.id); requireThat(old === undefined || old === sample.wire, `${sample.id}: full output wire divergence`); fingerprints.set(sample.id, sample.wire);
    const key = `${side(process.invocation.label)}/${sample.id}`, prior = replays.get(key);
    requireThat(prior === undefined || prior === sample.work, `${key}: genuine work replay instability`); replays.set(key, sample.work);
  }
  requireThat(fingerprints.size === 82 && replays.size === 164, "complete 82 output/164 source-work witnesses required");
  const processAt = (packet: Packet, mode: Mode, label: Label, run: number): Process => {
    const matches = parsed.filter((process) => { const item = process.invocation; return item.packet === packet && item.mode === mode && item.label === label && item.run === run; });
    requireThat(matches.length === 1, "missing/ambiguous raw process"); return get(matches, 0, "process");
  };
  const sampleAt = (process: Process, id: string): Sample => { const sample = process.samples.find((item) => item.id === id); requireThat(sample !== undefined, "missing actual sample"); return sample; };
  const cells = manifest.cells.map((cell) => {
    const observations = (label: "B" | "C") => [0, 1, 2].map((run) => { const values = sampleAt(processAt(cell.packet, "observe", label, run), cell.id).allocations; requireThat(values !== null, "allocation observation absent"); return values; });
    const b = observations("B"), c = observations("C"), firstB = get(b, 0, "B allocation"), firstC = get(c, 0, "C allocation");
    for (const values of b) equal(values, firstB, `${cell.id} B allocation repetition`);
    for (const values of c) equal(values, firstC, `${cell.id} C allocation repetition`);
    requireThat(firstC.calls <= firstB.calls && firstC.peak <= firstB.peak && firstC.live <= firstB.live, `${cell.id}: allocation/live/peak regression`);
    const counts = (label: "B" | "C") => [0, 1, 2].map((run) => { const count = processAt(cell.packet, "instruction", label, run).ir.get(instructionId(cell.packet, cell.id)); requireThat(count !== undefined, "actual Ir absent"); return count; });
    const bIr = counts("B"), cIr = counts("C"), b0 = get(bIr, 0, "B Ir"), c0 = get(cIr, 0, "C Ir");
    requireThat(bIr.every((value) => value === b0) && cIr.every((value) => value === c0), `${cell.id}: Ir repeat instability`);
    requireThat(c0 <= b0, `${cell.id}: actual Ir regression`);
    const pairs = (before: Label, after: Label): [number, number][] => SCHEDULE.map((block) => {
      const a = sampleAt(processAt(cell.packet, "time", before, block.block), cell.id).elapsed, z = sampleAt(processAt(cell.packet, "time", after, block.block), cell.id).elapsed;
      requireThat(a !== null && z !== null, "actual raw elapsed missing"); return [a, z];
    });
    return { packet: cell.packet, id: cell.id, acceptance: cell.acceptance, acceptance_hold_reason: cell.acceptance_hold_reason, full_wire_sha256: get([...fingerprints.entries()].filter(([key]) => key === cell.id), 0, "wire")[1],
      allocation_repeats: { B: b, C: c }, instruction_repeats: { B: bIr, C: cIr }, BC: pairedStats(pairs("B", "C")), AA: pairedStats(pairs("A1", "A2")) };
  });
  return { schema: "vize.l3-owner-perf-validation.v1", closure_evidence: false,
    scope: "D/S/Q only; time wire is an untimed validation; allocation/Ir end at return; host internal pass counts unavailable",
    cells_count: cells.length, process_count: parsed.length, schedule_sha256: SCHEDULE_SHA256,
    product_acceptance: cells.some((cell) => cell.acceptance === "observational-hold") ? "held-observational-native-participation" : "requires-separate-owning-acceptance-review",
    packet_counts: PACKETS.map((packet) => ({ packet, cells: cells.filter((cell) => cell.packet === packet).length, processes: parsed.filter((process) => process.invocation.packet === packet).length })),
    timing_status: cells.some((cell) => cell.BC.regression_detected) ? "regression-detected" : cells.some((cell) => cell.AA.aa_control_interval.excludes_one) ? "inconclusive-control-instability" : cells.every((cell) => cell.BC.no_increase_supported) ? "supports-no-increase-under-stated-assumptions" : "inconclusive-for-zero-regression", cells };
}
