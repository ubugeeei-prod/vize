import assert from "node:assert/strict";
import fs from "node:fs";
import type { Condition } from "./analysis.ts";

export function json(file: string): unknown {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
export function record(value: unknown): Record<string, unknown> {
  assert.ok(isRecord(value));
  return value;
}
export function string(value: unknown): string {
  assert.equal(typeof value, "string");
  assert.ok(typeof value === "string");
  return value;
}
export function integer(value: unknown, minimum = 0): number {
  assert.ok(typeof value === "number" && Number.isSafeInteger(value) && value >= minimum);
  return value;
}
export function finite(value: unknown, minimum = 0): number {
  assert.ok(typeof value === "number" && Number.isFinite(value) && value >= minimum);
  return value;
}
export function sha(value: unknown, width = 64): string {
  const result = string(value);
  assert.match(result, new RegExp(`^[a-f0-9]{${width}}$`, "u"));
  return result;
}
export function array(value: unknown): unknown[] {
  assert.ok(Array.isArray(value));
  return value;
}
export function call(module: Record<string, unknown>, key: string, args: unknown[]): unknown {
  const fn = module[key];
  assert.equal(typeof fn, "function", key);
  assert.ok(typeof fn === "function");
  return Reflect.apply(fn, module, args);
}
export function environment(value: unknown): NodeJS.ProcessEnv {
  const result: NodeJS.ProcessEnv = {};
  for (const [key, entry] of Object.entries(record(value))) {
    if (entry === undefined) result[key] = undefined;
    else result[key] = string(entry);
  }
  return result;
}
export function condition(value: unknown): Condition {
  assert.ok(value === "A1" || value === "A2" || value === "B");
  return value;
}
export interface SourceIdentity {
  head: string;
  tree: string;
  workingDiff: string;
  cargoLock: string;
  pnpmLock: string;
  vitrineSourceTree: string;
  glyphSourceTree: string;
}
export function assertSourceIdentity(value: unknown): asserts value is SourceIdentity {
  const row = record(value);
  for (const key of ["head", "tree", "vitrineSourceTree", "glyphSourceTree"]) sha(row[key], 40);
  for (const key of ["workingDiff", "cargoLock", "pnpmLock"]) sha(row[key]);
}
export interface Prebuild {
  source: SourceIdentity;
}
export function assertPrebuild(value: unknown): asserts value is Prebuild {
  assertSourceIdentity(record(value).source);
}
export interface NativeIdentity {
  kind: "native";
  token: string;
}
export function assertNativeIdentity(value: unknown): asserts value is NativeIdentity {
  const row = record(value);
  assert.equal(row.kind, "native");
  sha(row.token, 32);
}

export interface Packet {
  filename: string;
  errorCount: number;
  warningCount: number;
  diagnostics: { rule: string; severity: "error" | "warning"; [key: string]: unknown }[];
  [key: string]: unknown;
}
export function assertPacket(value: unknown): asserts value is Packet {
  const row = record(value);
  string(row.filename);
  const errors = integer(row.errorCount),
    warnings = integer(row.warningCount);
  const diagnostics = array(row.diagnostics);
  let actualErrors = 0,
    actualWarnings = 0;
  for (const item of diagnostics) {
    const diagnostic = record(item);
    string(diagnostic.rule);
    string(diagnostic.message);
    assert.ok(diagnostic.severity === "error" || diagnostic.severity === "warning");
    if (diagnostic.severity === "error") actualErrors++;
    else actualWarnings++;
    assert.ok(diagnostic.help === null || typeof diagnostic.help === "string");
    const location = record(diagnostic.location);
    for (const key of ["start", "end"]) {
      const position = record(location[key]);
      integer(position.line, 1);
      integer(position.column, 1);
      integer(position.offset);
    }
    if (diagnostic.fix !== undefined && diagnostic.fix !== null) {
      const fix = record(diagnostic.fix);
      string(fix.message);
      for (const edit of array(fix.edits)) {
        const e = record(edit);
        integer(e.start);
        integer(e.end);
        string(e.newText);
      }
    }
  }
  assert.equal(errors, actualErrors);
  assert.equal(warnings, actualWarnings);
  assert.equal(diagnostics.length, errors + warnings);
}
export interface CorpusRow {
  shard: number;
  position: number;
  milliseconds: number;
  packet: Packet;
}
export function assertCorpusRow(value: unknown): asserts value is CorpusRow {
  const row = record(value);
  integer(row.shard);
  integer(row.position);
  finite(row.milliseconds);
  assertPacket(row.packet);
}
export interface Worker {
  helperSha256: string;
  nativeToken: string;
  rows: CorpusRow[];
}
export function assertWorker(value: unknown): asserts value is Worker {
  const row = record(value);
  sha(row.helperSha256);
  sha(row.nativeToken, 32);
  for (const item of array(row.rows)) assertCorpusRow(item);
}
export interface Corpus {
  condition: Condition;
  helperSha256: string;
  cpus: number;
  shards: number;
  workers: {
    index: number;
    status: number;
    signal: null;
    goBudget: string | null;
    result: Worker;
  }[];
  rows: CorpusRow[];
}
export function assertCorpus(value: unknown): asserts value is Corpus {
  const row = record(value);
  condition(row.condition);
  sha(row.helperSha256);
  integer(row.cpus, 1);
  const shards = integer(row.shards, 1);
  const workers = array(row.workers);
  assert.equal(workers.length, shards);
  const indexes = new Set<number>();
  const workerRows: CorpusRow[] = [];
  for (const item of workers) {
    const worker = record(item);
    const index = integer(worker.index);
    assert.ok(index < shards && !indexes.has(index));
    indexes.add(index);
    assert.equal(worker.status, 0);
    assert.equal(worker.signal, null);
    assert.ok(worker.goBudget === null || typeof worker.goBudget === "string");
    assertWorker(worker.result);
    for (const [position, row] of worker.result.rows.entries()) {
      assert.equal(row.shard, index);
      assert.equal(row.position, position);
    }
    workerRows.push(...worker.result.rows);
  }
  const rows = array(row.rows);
  assert.equal(rows.length, 569, "retain the entire original 569-SFC corpus");
  for (const item of rows) assertCorpusRow(item);
  assert.equal(rows.length, workerRows.length);
  const names = new Set(
    rows.map((item) => {
      assertCorpusRow(item);
      return item.packet.filename;
    }),
  );
  assert.equal(names.size, rows.length, "no corpus packet may be dropped or repeated");
  workerRows.sort((a, b) => a.packet.filename.localeCompare(b.packet.filename));
  assert.deepEqual(rows, workerRows);
}
export interface Receipt {
  mode?: "ui-conformance";
  commandStartedAt: number;
  commandFinishedAt: number;
  commandReturnCode: number;
  observationWalltimeSeconds: Record<string, number>;
  observerFileHash: { bytes: number; seconds: number };
}
export function assertReceipt(value: unknown): asserts value is Receipt {
  const row = record(value);
  assert.ok(row.mode === undefined || row.mode === "ui-conformance");
  const started = finite(row.commandStartedAt, 1);
  assert.ok(finite(row.commandFinishedAt, 1) >= started);
  integer(row.commandReturnCode);
  for (const entry of Object.values(record(row.observationWalltimeSeconds))) finite(entry);
  const hashing = record(row.observerFileHash);
  integer(hashing.bytes);
  finite(hashing.seconds);
}
export interface Resources {
  interval_ms: number;
  samples: number;
  sampled_native_actors: number;
  peaks: {
    tree_rss_kib: number;
    tree_threads: number;
    native_rss_kib: number;
    native_threads: number;
    native_processes: number;
  };
  actors: unknown[];
}
export function assertResources(value: unknown): asserts value is Resources {
  const row = record(value);
  integer(row.interval_ms, 1);
  integer(row.samples, 1);
  const actors = integer(row.sampled_native_actors, 1);
  const entries = array(row.actors);
  assert.equal(entries.length, actors);
  const peaks = record(row.peaks);
  for (const key of [
    "tree_rss_kib",
    "tree_threads",
    "native_rss_kib",
    "native_threads",
    "native_processes",
  ])
    integer(peaks[key], 1);
  for (const entry of entries) {
    const actor = record(entry);
    integer(actor.pid, 1);
    integer(actor.parent);
    string(actor.executable);
    assert.ok(actor.GOMAXPROCS === null || typeof actor.GOMAXPROCS === "string");
    integer(actor.peak_rss_kib);
    integer(actor.peak_threads, 1);
  }
}
export interface MeterSummary {
  pid: number;
  startTicks: number;
  rows: number;
  validCpuIoRows: number;
  cadenceRows: number;
  counterGaps: number;
  clockTicksPerSecond: number;
  captureChanged: false;
  qualified: true;
}
export function assertMeter(value: unknown, pid: number): asserts value is MeterSummary {
  const row = record(value);
  assert.equal(row.pid, pid);
  integer(row.startTicks, 1);
  integer(row.rows, 1);
  const valid = integer(row.validCpuIoRows, 1);
  assert.ok(valid <= integer(row.rows));
  integer(row.cadenceRows, 1);
  integer(row.counterGaps);
  integer(row.clockTicksPerSecond, 1);
  assert.equal(row.captureChanged, false);
  assert.equal(row.qualified, true);
  for (const key of ["first", "last"]) {
    const cpu = record(row[key]);
    assert.equal(cpu.pid, pid);
    assert.equal(cpu.startTicks, row.startTicks);
    for (const field of [
      "selfUserTicks",
      "selfSystemTicks",
      "waitedChildUserTicks",
      "waitedChildSystemTicks",
    ])
      integer(cpu[field]);
  }
  for (const key of ["firstIo", "lastIo"]) {
    const io = record(row[key]);
    for (const counter of [
      "rchar",
      "wchar",
      "syscr",
      "syscw",
      "read_bytes",
      "write_bytes",
      "cancelled_write_bytes",
    ])
      integer(io[counter]);
    for (const entry of Object.values(io)) integer(entry);
  }
  assert.ok(integer(row.validCpuIoRows) + integer(row.counterGaps) === integer(row.rows));
  assert.ok(integer(row.cadenceRows) <= integer(row.rows));
  for (const field of [
    "selfUserTicks",
    "selfSystemTicks",
    "waitedChildUserTicks",
    "waitedChildSystemTicks",
  ])
    assert.ok(integer(record(row.last)[field]) >= integer(record(row.first)[field]));
}
export interface Blocks {
  blocks: Condition[][];
  fixedPasses: number;
  expectedNativePackets: number;
  corpus: { sfcFiles: number };
  helperSha256: { original: string; candidate: string };
  cohorts: { name: "light" | "canonical"; passes: number; packets: number }[];
}
export function assertBlocks(value: unknown): asserts value is Blocks {
  const row = record(value);
  const blocks = array(row.blocks);
  assert.equal(blocks.length, 6);
  const orders = new Set<string>();
  const positions = { A1: [0, 0, 0], A2: [0, 0, 0], B: [0, 0, 0] };
  for (const block of blocks) {
    const order = array(block);
    assert.equal(order.length, 3);
    const labels = order.map(condition);
    assert.equal(new Set(labels).size, 3);
    assert.ok(!orders.has(labels.join(",")));
    orders.add(labels.join(","));
    for (const [index, label] of labels.entries()) positions[label][index]++;
  }
  for (const counts of Object.values(positions)) assert.deepEqual(counts, [2, 2, 2]);
  assert.equal(row.fixedPasses, 18);
  const corpus = record(row.corpus);
  assert.equal(corpus.sfcFiles, 569);
  assert.equal(row.expectedNativePackets, 18 * 569);
  assert.equal(row.totalPasses, 36);
  assert.equal(row.totalExpectedNativePackets, 36 * 569);
  const cohorts = array(row.cohorts);
  assert.equal(cohorts.length, 2);
  assert.deepEqual(
    cohorts.map((cohort) => record(cohort).name),
    ["light", "canonical"],
  );
  for (const cohort of cohorts) {
    assert.equal(record(cohort).passes, 18);
    assert.equal(record(cohort).packets, 18 * 569);
  }
  const helpers = record(row.helperSha256);
  sha(helpers.original);
  sha(helpers.candidate);
}
export interface Central {
  reviewedForDispatch: boolean;
  source: {
    finalBase: string;
    finalCandidate: string;
    expectedRootCargoLockSha256: string;
    onlyVariantPath: string;
    candidateSha256: string;
    originalSha256: string;
    variantTree: string;
  };
  canonicalObserver: Record<string, string>;
  environment: Record<string, string | null>;
  runtime: { typescriptVersion: string; typescriptSha256: string };
  safeBaseQualification: { qualificationSha256: string; source: string; run: number; job: number };
}
export function assertCentral(value: unknown): asserts value is Central {
  const row = record(value);
  assert.equal(typeof row.reviewedForDispatch, "boolean");
  const source = record(row.source);
  sha(source.finalBase, 40);
  sha(source.finalCandidate, 40);
  sha(source.variantTree, 40);
  sha(source.expectedRootCargoLockSha256);
  assert.equal(source.onlyVariantPath, "npm/ui/scripts/source-quality/lint-sfc.ts");
  sha(source.candidateSha256);
  sha(source.originalSha256);
  const helpers = record(row.canonicalObserver);
  assert.deepEqual(Object.keys(helpers).sort(), [
    "native-fault-core.ts",
    "native-fault-evidence.ts",
    "native-fault-resources.ts",
    "native-fault-retention.ts",
    "native-fault-support.ts",
  ]);
  for (const entry of Object.values(helpers)) sha(entry);
  const env = record(row.environment);
  assert.ok(Object.keys(env).length >= 10);
  for (const key of [
    "NODE_OPTIONS",
    "CARGO_BUILD_JOBS",
    "CARGO_INCREMENTAL",
    "RUSTUP_TOOLCHAIN",
    "GOMAXPROCS",
  ])
    assert.ok(Object.hasOwn(env, key), key);
  for (const entry of Object.values(env)) assert.ok(entry === null || typeof entry === "string");
  const runtime = record(row.runtime);
  assert.equal(runtime.typescriptVersion, "7.0.2");
  sha(runtime.typescriptSha256);
  const safe = record(row.safeBaseQualification);
  sha(safe.qualificationSha256);
  assert.equal(safe.source, source.finalBase);
  integer(safe.run, 1);
  integer(safe.job, 1);
  assert.equal(safe.contexts, 4);
  assert.equal(safe.metadataExit, 0);
  assert.equal(safe.fatalAuditExit, 0);
  assert.equal(row.fixedPasses, 36);
  assert.equal(row.expectedNativePackets, 36 * 569);
}

export function assertSafeQualification(value: unknown, expectedSource: string): void {
  const row = record(value);
  assert.equal(row.source, expectedSource);
  sha(row.creusotSource, 40);
  sha(row.creusotWrapperSha256);
  sha(row.auditConfigSha256);
  assert.equal(row.trackedTreeUnchanged, true);
  const contexts = array(row.contexts);
  assert.equal(contexts.length, 4);
  const expected = new Set([
    "Cargo.lock",
    "crates/vize_incremental/providers/graph/Cargo.lock",
    "editors/zed/Cargo.lock",
    "tests/formal/creusot/Cargo.lock",
  ]);
  for (const entry of contexts) {
    const context = record(entry);
    assert.ok(
      expected.delete(string(context.lock)),
      "each safe lock context must appear exactly once",
    );
    sha(context.lockSha256);
    sha(context.advisoryDb, 40);
    assert.equal(context.metadataExit, 0);
    assert.equal(context.auditExit, 0);
    for (const key of ["lockUnchanged", "freshCargoHome", "freshAdvisoryDb", "qualified"])
      assert.equal(context[key], true);
    assert.deepEqual(context.selectedVersions, ["0.2.19"]);
    const command = array(context.metadataCommand).map(string);
    assert.ok(command.includes("--locked") && command.includes("metadata"));
  }
  assert.equal(expected.size, 0);
}
export function assertAdversarial(
  value: unknown,
): asserts value is { name: string; packet: Packet }[] {
  const rows = array(value);
  assert.equal(rows.length, 14);
  const names = new Set<string>();
  for (const entry of rows) {
    const row = record(entry);
    const name = string(row.name);
    assert.ok(!names.has(name));
    names.add(name);
    assertPacket(row.packet);
  }
  assert.deepEqual(
    [...names],
    [
      "cold",
      "repeat",
      "source-edit",
      "dependency-promise",
      "dependency-edit-unchanged-source",
      "bad-config-A",
      "bad-config-B",
      "bad-config-A-repeat",
      "repaired-config",
      "missing-runtime",
      "missing-runtime-repeat",
      "runtime-recovered",
      "separate-project",
      "original-project-after-other",
    ],
  );
}
