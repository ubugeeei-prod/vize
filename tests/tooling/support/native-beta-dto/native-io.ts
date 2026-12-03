import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import type { Syscall } from "./audit-wire-types.ts";
import { ExecveHandoffs } from "./execve-handoff.ts";
import {
  deriveMergedTrace,
  type MergedTraceAuthority,
  type MergedTracePoint,
} from "./merged-trace.ts";
import {
  registerExplicitIoSpan,
  registerMergedCompletion,
  registerMergedPoint,
  type NativeCompletion,
  type NativeTimedObservation,
} from "./native-completion-order.ts";
export {
  compareNativeCompletionOrder,
  requireCompletedBefore,
  requireObservedEntryBefore,
  type NativeCompletion,
  type NativeTimedObservation,
} from "./native-completion-order.ts";

interface NativeIoPayload {
  at: string;
  op: "read" | "write";
  syscall: "read" | "write" | "readv" | "writev";
  fd: number;
  data: Buffer | null;
  requestedBytes: number | null;
  iovCount: number | null;
  iovecs: Array<{ data: Buffer; requestedBytes: number }> | null;
  argumentsComplete: boolean;
  rawArguments: string;
  rawResult: string;
}
export type ParsedNativeIo = NativeIoPayload &
  (
    | {
        outcome: "completed";
        returnedBytes: number;
        data: Buffer;
        completedData: Buffer;
        requestedBytes: number;
        argumentsComplete: true;
      }
    | {
        outcome: "unknown";
        returnedBytes: null;
        data: Buffer;
        requestedBytes: number;
        argumentsComplete: true;
      }
    | { outcome: "failed"; returnedBytes: number }
  );
type NativeIoProvenance = NativeTimedObservation & { file: string };
export type UnknownNativeWrite = Extract<ParsedNativeIo, { outcome: "unknown" }> &
  NativeIoProvenance;
export type FailedNativeWrite = Extract<ParsedNativeIo, { outcome: "failed" }> & NativeIoProvenance;
export function requireNoUnknownNativeWrites(writes: readonly UnknownNativeWrite[]) {
  assert.equal(writes.length, 0, "Unobserved native writes refuse current qualification");
}
export function requireSingleTerminalStderrRole(
  observedOwners: readonly number[],
  states: readonly { nativeOwner: number; unknownWrites: readonly UnknownNativeWrite[] }[],
) {
  assert.equal(observedOwners.length, 1, "one terminal stderr owner per role required");
  const unknown = states.flatMap((state) =>
    state.unknownWrites.map((write) => ({ nativeOwner: state.nativeOwner, write })),
  );
  assert.equal(unknown.length, 1, "exactly one native unknown write per role required");
  assert.equal(unknown[0]!.nativeOwner, observedOwners[0]);
}
export interface NativeThreadExit {
  tid: number;
  at: string;
  code: number;
  line?: number;
  mergedEntry?: MergedTracePoint;
}
export interface NativeExitGroup {
  tid: number;
  at: string;
  code: number;
  line?: number;
  rawResult?: string | null;
  mergedEntry?: MergedTracePoint;
}
export interface NativeUnfinishedOperation {
  tid: number;
  file: string;
  line: number;
  at: string;
  raw: string;
}

type ExitWindowRow = NativeExitGroup | NativeThreadExit | UnknownNativeWrite;
type ExitWindowKind = "exit-group" | "thread-exit" | "unknown-write";
function exitWindowIdentity(kind: ExitWindowKind, row: ExitWindowRow) {
  return {
    kind,
    tid: row.tid,
    at: row.at,
    line: row.line,
    startedLine: "startedLine" in row ? row.startedLine : undefined,
    mergedEntry: row.mergedEntry,
    code: "code" in row ? row.code : undefined,
    rawResult: "rawResult" in row ? row.rawResult : undefined,
    file: "file" in row ? row.file : undefined,
    payloadHex: "data" in row ? row.data.toString("hex") : undefined,
    fd: "fd" in row ? row.fd : undefined,
    op: "op" in row ? row.op : undefined,
    syscall: "syscall" in row ? row.syscall : undefined,
    requestedBytes: "requestedBytes" in row ? row.requestedBytes : undefined,
    returnedBytes: "returnedBytes" in row ? row.returnedBytes : undefined,
    argumentsComplete: "argumentsComplete" in row ? row.argumentsComplete : undefined,
    rawArguments: "rawArguments" in row ? row.rawArguments : undefined,
    outcome: "outcome" in row ? row.outcome : undefined,
    completion: "completion" in row ? row.completion : undefined,
    iovCount: "iovCount" in row ? row.iovCount : undefined,
    iovecValues:
      "iovecs" in row
        ? JSON.stringify(
            row.iovecs?.map((part) => ({
              payloadHex: part.data.toString("hex"),
              requestedBytes: part.requestedBytes,
            })) ?? null,
          )
        : undefined,
  };
}
const exitWindowRows = new WeakMap<object, Readonly<ReturnType<typeof exitWindowIdentity>>>();
function registerNativeExitWindowRow<T extends ExitWindowRow>(kind: ExitWindowKind, row: T): T {
  assert.equal(exitWindowRows.has(row), false, "one original exit-window row binding");
  exitWindowRows.set(row, Object.freeze(exitWindowIdentity(kind, row)));
  return row;
}
/** Read-only authentication; only this module's actual parser can bind an original row. */
export function requireOriginalNativeExitWindowRow(kind: ExitWindowKind, row: ExitWindowRow) {
  const original = exitWindowRows.get(row);
  assert.ok(original, "original parsed exit-window row required");
  const current = exitWindowIdentity(kind, row);
  for (const key of [
    "kind",
    "tid",
    "at",
    "line",
    "startedLine",
    "mergedEntry",
    "code",
    "rawResult",
    "file",
    "payloadHex",
    "fd",
    "op",
    "syscall",
    "requestedBytes",
    "returnedBytes",
    "argumentsComplete",
    "rawArguments",
    "outcome",
    "completion",
    "iovCount",
    "iovecValues",
  ] as const)
    assert.equal(current[key], original[key], `original exit-window ${key} required`);
  assert.ok(row.mergedEntry, "original merged exit-window provenance required");
  assert.ok(typeof row.line === "number" && Number.isSafeInteger(row.line));
  return { ...row, line: row.line };
}

const unhex = (value: string) => Buffer.from(value.replaceAll("\\x", ""), "hex");
/** Returned bytes and unobserved attempts are deliberately separate. */
export function parseNativeIo(line: string): ParsedNativeIo | null {
  const failed =
    /^([0-9]+\.[0-9]+) (read|write|readv|writev)\((-?[0-9]+), (.*)\)\s+=\s+(-[0-9]+)(.*)$/u.exec(
      line,
    );
  const opaqueFailure = (): ParsedNativeIo => {
    assert.ok(failed);
    const operation = failed[2]!,
      read = operation.startsWith("read");
    return {
      at: failed[1]!,
      op: read ? "read" : "write",
      syscall: read
        ? operation.endsWith("v")
          ? "readv"
          : "read"
        : operation.endsWith("v")
          ? "writev"
          : "write",
      fd: Number(failed[3]),
      data: null,
      requestedBytes: null,
      iovCount: null,
      iovecs: null,
      argumentsComplete: false,
      rawArguments: failed[4]!,
      rawResult: failed[5]! + failed[6]!,
      outcome: "failed",
      returnedBytes: Number(failed[5]),
    };
  };
  try {
    const call =
      /^([0-9]+\.[0-9]+) (read|write)\(([0-9]+),\s+"((?:\\x[0-9a-f]{2})*)",\s+([0-9]+)\s*\)\s+=\s+(-?[0-9]+|\?)(.*)$/u.exec(
        line,
      );
    const vector =
      /^([0-9]+\.[0-9]+) (readv|writev)\(([0-9]+),\s+\[(.*)\],\s+([0-9]+)\s*\)\s+=\s+(-?[0-9]+|\?)(.*)$/u.exec(
        line,
      );
    if (!call && !vector) {
      if (failed) return opaqueFailure();
      assert.ok(!/^[0-9]+\.[0-9]+ writev?\(/u.test(line), "unsupported native write attempt");
      return null;
    }
    const at = (call ?? vector)![1]!,
      operation = (call ?? vector)![2]!,
      fd = Number((call ?? vector)![3]);
    const encoded = (call ?? vector)![4]!;
    const iovecs: Array<{ data: Buffer; requestedBytes: number }> | null = call ? null : [];
    if (iovecs) {
      let offset = 0;
      while (offset < encoded.length) {
        const entry = /^\s*\{iov_base="((?:\\x[0-9a-f]{2})*)",\s*iov_len=([0-9]+)\}\s*/u.exec(
          encoded.slice(offset),
        );
        assert.ok(entry, "complete captured iovec required");
        const data = unhex(entry[1]!),
          requestedBytes = Number(entry[2]);
        assert.ok(Number.isSafeInteger(requestedBytes) && requestedBytes >= data.length);
        iovecs.push({ data, requestedBytes });
        offset += entry[0].length;
        if (offset === encoded.length) break;
        assert.equal(encoded[offset++], ",", "complete iovec separator required");
        assert.ok(offset < encoded.length, "truncated iovec list");
      }
      assert.equal(
        iovecs.length,
        Number(vector![5]),
        "iovcnt must match the complete captured vector",
      );
    }
    const iovCount = call ? null : Number(vector![5]);
    assert.ok(iovCount === null || Number.isSafeInteger(iovCount));
    const data = call ? unhex(encoded) : Buffer.concat(iovecs!.map((row) => row.data));
    const requestedBytes = call
      ? Number(call[5])
      : iovecs!.reduce((sum, row) => sum + row.requestedBytes, 0);
    const result = (call ?? vector)![6]!,
      rawResult = result + (call ?? vector)![7]!;
    const returnedBytes = result === "?" ? null : Number(result);
    assert.ok(Number.isSafeInteger(requestedBytes) && requestedBytes >= 0);
    let completedData: Buffer | null = null;
    if (returnedBytes !== null && returnedBytes >= 0) {
      assert.ok(
        returnedBytes <= requestedBytes && data.length >= returnedBytes,
        "truncated successful native syscall",
      );
      if (iovecs) {
        let remaining = returnedBytes;
        const prefixes: Buffer[] = [];
        for (const row of iovecs) {
          const needed = Math.min(row.requestedBytes, remaining);
          assert.ok(
            row.data.length >= needed,
            "returned bytes must be captured in their own iovec",
          );
          prefixes.push(row.data.subarray(0, needed));
          remaining -= needed;
        }
        assert.equal(remaining, 0);
        completedData = Buffer.concat(prefixes);
      } else completedData = data.subarray(0, returnedBytes);
    } else if (operation.startsWith("write"))
      assert.equal(data.length, requestedBytes, "whole attempted native write payload required");
    const end = /\)\s+=/u.exec(line)!.index;
    const payload = {
      at,
      op: operation.startsWith("read") ? ("read" as const) : ("write" as const),
      syscall: call
        ? operation === "read"
          ? ("read" as const)
          : ("write" as const)
        : operation === "readv"
          ? ("readv" as const)
          : ("writev" as const),
      fd,
      data,
      requestedBytes,
      iovCount,
      iovecs,
      argumentsComplete: true as const,
      rawArguments: line.slice(line.indexOf("(") + 1, end),
      rawResult,
    };
    if (returnedBytes === null) return { ...payload, returnedBytes, outcome: "unknown" };
    if (returnedBytes < 0) return { ...payload, returnedBytes, outcome: "failed" };
    assert.ok(completedData);
    return { ...payload, returnedBytes, completedData, outcome: "completed" };
  } catch (error) {
    if (failed) return opaqueFailure();
    throw error;
  }
}

export async function readNativeTrace(
  root: string,
  executable: string,
  mergedAuthority?: MergedTraceAuthority,
) {
  const hasMergedTrace = fs.existsSync(path.join(root, "syscalls.merged"));
  assert.equal(
    hasMergedTrace,
    mergedAuthority !== undefined,
    "merged trace and exact source authority must be provided together",
  );
  const merged = mergedAuthority ? await deriveMergedTrace(root, mergedAuthority) : null;
  const traceRoot = merged?.directory ?? root;
  const handoffs = new ExecveHandoffs(),
    lastLines = new Map<number, number>();
  const files = fs
    .readdirSync(traceRoot)
    .filter((file) => /^syscalls\.[0-9]+$/u.test(file))
    .sort();
  assert.ok(files.length, "Actual native syscalls required");
  const threads = new Map<number, number>(),
    exits = new Map<number, number>();
  const threadExits: NativeThreadExit[] = [],
    exitGroups: NativeExitGroup[] = [];
  const leaders: Array<{ pid: number; argvObservation: string; lsp: boolean }> = [];
  const records: Array<
      Syscall & NativeTimedObservation & { startedLine: number; completion: NativeCompletion }
    > = [],
    unknownWrites: UnknownNativeWrite[] = [],
    failedWrites: FailedNativeWrite[] = [];
  const eofReads: Array<NativeTimedObservation & { fd: number; completion: NativeCompletion }> = [];
  const zeroCapacityReads: Array<
    Extract<ParsedNativeIo, { outcome: "completed" }> & NativeIoProvenance
  > = [];
  const unfinishedOperations: NativeUnfinishedOperation[] = [];
  for (const file of files) {
    const tid = Number(file.split(".").at(-1));
    let pending: { text: string; line: number } | undefined;
    let unbounded: NativeCompletion | undefined;
    let lineNumber = 0;
    for await (const original of createInterface({
      input: fs.createReadStream(path.join(traceRoot, file)),
      crlfDelay: Infinity,
    })) {
      lineNumber++;
      const observedAt = /^([0-9]+\.[0-9]+) /u.exec(original)?.[1];
      const currentMerged = merged?.point(tid, lineNumber);
      if (currentMerged) registerMergedPoint(currentMerged);
      if (unbounded && observedAt) {
        unbounded.returnedBy = {
          at: observedAt,
          line: lineNumber,
          basis: "next-same-thread-event",
        };
        unbounded = undefined;
      }
      let line = original;
      let startedLine = lineNumber;
      let resumed = false;
      if (handoffs.observe(tid, file, lineNumber, line, pending !== undefined)) continue;
      if (line.includes("<unfinished ...>")) {
        assert.equal(pending, undefined, "Unobserved nested syscall");
        pending = { text: line.replace("<unfinished ...>", ""), line: lineNumber };
        continue;
      }
      if (line.includes("resumed>")) {
        assert.ok(pending, `${file}:${lineNumber}: Resumed syscall has no observed start`);
        startedLine = pending.line;
        resumed = true;
        line = pending.text + line.slice(line.indexOf("resumed>") + "resumed>".length);
        pending = undefined;
      }
      const mergedEntry = merged?.point(tid, startedLine);
      if (mergedEntry) registerMergedPoint(mergedEntry);
      const exit = /^([0-9]+\.[0-9]+) \+\+\+ exited with ([0-9]+) \+\+\+/u.exec(line);
      if (exit) {
        exits.set(tid, Number(exit[2]));
        threadExits.push(
          registerNativeExitWindowRow("thread-exit", {
            tid,
            at: exit[1]!,
            code: Number(exit[2]),
            line: lineNumber,
            ...(mergedEntry && { mergedEntry }),
          }),
        );
      }
      const group = /^([0-9]+\.[0-9]+) exit_group\(([0-9]+)\s*\)/u.exec(line);
      if (group)
        exitGroups.push(
          registerNativeExitWindowRow("exit-group", {
            tid,
            at: group[1]!,
            code: Number(group[2]),
            line: startedLine,
            rawResult: /\)\s+=\s+(.+)$/u.exec(line)?.[1] ?? null,
            ...(mergedEntry && { mergedEntry }),
          }),
        );
      if (line.includes("execve(") && line.endsWith("= 0")) {
        const decoded = line.replace(/(?:\\x[0-9a-f]{2})+/gu, (value) =>
          unhex(value).toString("utf8"),
        );
        if (decoded.includes(executable))
          leaders.push({ pid: tid, argvObservation: decoded, lsp: decoded.includes("--lsp") });
      }
      const child = /clone(?:3)?\(.*\)\s+=\s+([0-9]+)$/u.exec(line);
      if (child && line.includes("CLONE_THREAD")) threads.set(Number(child[1]), tid);
      const call = parseNativeIo(line);
      if (!call) continue;
      assert.ok(observedAt);
      const completion: NativeCompletion = {
        returnedAt: resumed ? observedAt : null,
        returnedBy: resumed ? { at: observedAt, line: lineNumber, basis: "explicit-resume" } : null,
      };
      if (call.outcome !== "unknown" && mergedEntry && currentMerged) {
        completion.merged = Object.freeze({
          captureSha256: mergedEntry.captureSha256,
          entryLine: mergedEntry.line,
          completionLine: currentMerged.line,
        });
        registerMergedCompletion(completion.merged);
        const at = call.at;
        registerExplicitIoSpan({ tid, at, line: lineNumber, startedLine, completion, mergedEntry });
      }
      const provenance = mergedEntry ? { mergedEntry } : {};
      if (call.outcome !== "unknown" && !resumed) unbounded = completion;
      if (call.outcome !== "completed") {
        if (call.op === "write") {
          if (call.outcome === "unknown")
            unknownWrites.push(
              registerNativeExitWindowRow("unknown-write", {
                ...call,
                ...provenance,
                tid,
                file,
                line: lineNumber,
                startedLine,
              }),
            );
          else {
            failedWrites.push({
              ...call,
              ...provenance,
              completion,
              tid,
              file,
              line: lineNumber,
              startedLine,
            });
          }
        }
        continue;
      }
      if (call.returnedBytes === 0 && call.op === "read" && call.requestedBytes > 0)
        eofReads.push({
          ...provenance,
          tid,
          fd: call.fd,
          at: call.at,
          line: lineNumber,
          startedLine,
          completion,
        });
      if (call.op === "read" && call.requestedBytes === 0)
        zeroCapacityReads.push({
          ...call,
          ...provenance,
          completion,
          tid,
          file,
          line: lineNumber,
          startedLine,
        });
      if (call.returnedBytes)
        records.push({
          at: call.at,
          ...provenance,
          completion,
          startedLine,
          op: call.op,
          fd: call.fd,
          tid,
          data: call.completedData,
          file,
          line: lineNumber,
        });
    }
    lastLines.set(tid, lineNumber);
    if (pending && handoffs.adoptUnfinished(tid, file, pending.line, pending.text))
      pending = undefined;
    if (pending) {
      const normalized = pending.text.trimEnd().replace(/\)?$/u, ") = ?");
      const write = /^([0-9]+\.[0-9]+) writev?\(/u.test(pending.text)
        ? parseNativeIo(normalized)
        : null;
      if (write) {
        assert.equal(write.outcome, "unknown");
        unknownWrites.push({ ...write, rawResult: "unfinished", tid, file, line: pending.line });
      } else
        unfinishedOperations.push({
          tid,
          file,
          line: pending.line,
          at: pending.text.split(" ")[0]!,
          raw: pending.text,
        });
    }
  }
  for (const tid of threads.keys())
    assert.ok(files.includes(`syscalls.${tid}`), "whole cloned thread trace required");
  const execveHandoffs = handoffs.resolve(threads, lastLines);
  for (const { tid, file, line, at, raw } of handoffs.unclaimed())
    unfinishedOperations.push({ tid, file, line, at, raw });
  for (const handoff of execveHandoffs)
    assert.notEqual(
      handoff.executable,
      executable,
      "SDK execve handoff requires separate process-generation authority",
    );
  const trace = {
    files,
    threads,
    exits,
    leaders,
    records,
    eofReads,
    zeroCapacityReads,
    unknownWrites,
    failedWrites,
    threadExits,
    exitGroups,
    unfinishedOperations,
    execveHandoffs,
    mergedTrace: merged?.receipt ?? null,
  };
  rememberOriginalExitWindowTrace(trace);
  return trace;
}

export function nativeThreadOwner(threads: ReadonlyMap<number, number>, tid: number): number {
  const seen = new Set<number>();
  while (threads.has(tid)) {
    assert.ok(!seen.has(tid), "cyclic native thread ownership");
    seen.add(tid);
    tid = threads.get(tid)!;
  }
  return tid;
}
const exitWindowOwners = new WeakMap<
  object,
  {
    nativeOwner: number;
    members: Array<{ tid: number; parent: number | null }>;
    memberValues: ReadonlyArray<Readonly<{ tid: number; parent: number | null }>>;
    threadExits: NativeThreadExit[];
    exitValues: readonly NativeThreadExit[];
    exitGroups: NativeExitGroup[];
    groupValues: readonly NativeExitGroup[];
    unknownWrites: UnknownNativeWrite[];
    warningValues: readonly UnknownNativeWrite[];
    failedWrites: FailedNativeWrite[];
    failedValues: readonly FailedNativeWrite[];
    zeroCapacityReads: ParsedNativeTrace["zeroCapacityReads"];
    zeroValues: Readonly<ParsedNativeTrace["zeroCapacityReads"]>;
    unfinishedOperations: NativeUnfinishedOperation[];
    unfinishedValues: readonly NativeUnfinishedOperation[];
    rejectionContents: string;
  }
>();
type ParsedNativeTrace = Awaited<ReturnType<typeof readNativeTrace>>;
const exitWindowTraces = new WeakMap<
  object,
  {
    threads: ParsedNativeTrace["threads"];
    exits: ParsedNativeTrace["exits"];
    files: ParsedNativeTrace["files"];
    leaders: ParsedNativeTrace["leaders"];
    provenance: string;
    threadExits: ParsedNativeTrace["threadExits"];
    exitValues: readonly NativeThreadExit[];
    exitGroups: ParsedNativeTrace["exitGroups"];
    groupValues: readonly NativeExitGroup[];
    unknownWrites: ParsedNativeTrace["unknownWrites"];
    warningValues: readonly UnknownNativeWrite[];
    failedWrites: ParsedNativeTrace["failedWrites"];
    failedValues: Readonly<ParsedNativeTrace["failedWrites"]>;
    zeroCapacityReads: ParsedNativeTrace["zeroCapacityReads"];
    zeroValues: Readonly<ParsedNativeTrace["zeroCapacityReads"]>;
    unfinishedOperations: ParsedNativeTrace["unfinishedOperations"];
    unfinishedValues: Readonly<ParsedNativeTrace["unfinishedOperations"]>;
  }
>();
type RejectionInputs = Pick<
  ParsedNativeTrace,
  "failedWrites" | "zeroCapacityReads" | "unfinishedOperations"
>;
function terminalRejectionContents(input: RejectionInputs): string {
  const bytes = (data: Buffer | null) =>
    data === null
      ? null
      : { bytes: data.length, sha256: createHash("sha256").update(data).digest("hex") };
  const io = (row: FailedNativeWrite | ParsedNativeTrace["zeroCapacityReads"][number]) => ({
    ...row,
    data: bytes(row.data),
    iovecs:
      row.iovecs?.map((part) => ({
        data: bytes(part.data),
        requestedBytes: part.requestedBytes,
      })) ?? null,
    completedData: "completedData" in row ? bytes(row.completedData) : undefined,
  });
  return JSON.stringify({
    failedWrites: input.failedWrites.map(io),
    zeroCapacityReads: input.zeroCapacityReads.map(io),
    unfinishedOperations: input.unfinishedOperations,
  });
}
function exitWindowTraceProvenance(trace: ParsedNativeTrace): string {
  return JSON.stringify({
    files: trace.files,
    threads: [...trace.threads],
    exits: [...trace.exits],
    leaders: trace.leaders,
    mergedTrace: trace.mergedTrace,
    terminalRejections: terminalRejectionContents(trace),
  });
}
function rememberOriginalExitWindowTrace(trace: ParsedNativeTrace): void {
  exitWindowTraces.set(trace, {
    threads: trace.threads,
    exits: trace.exits,
    files: trace.files,
    leaders: trace.leaders,
    provenance: exitWindowTraceProvenance(trace),
    threadExits: trace.threadExits,
    exitValues: [...trace.threadExits],
    exitGroups: trace.exitGroups,
    groupValues: [...trace.exitGroups],
    unknownWrites: trace.unknownWrites,
    warningValues: [...trace.unknownWrites],
    failedWrites: trace.failedWrites,
    failedValues: [...trace.failedWrites],
    zeroCapacityReads: trace.zeroCapacityReads,
    zeroValues: [...trace.zeroCapacityReads],
    unfinishedOperations: trace.unfinishedOperations,
    unfinishedValues: [...trace.unfinishedOperations],
  });
}
function isOriginalExitWindowTrace(trace: ParsedNativeTrace): boolean {
  const original = exitWindowTraces.get(trace);
  if (
    !original ||
    trace.threads !== original.threads ||
    trace.exits !== original.exits ||
    trace.files !== original.files ||
    trace.leaders !== original.leaders ||
    exitWindowTraceProvenance(trace) !== original.provenance
  )
    return false;
  for (const [kind, rows, reference, values] of [
    ["thread-exit", trace.threadExits, original.threadExits, original.exitValues],
    ["exit-group", trace.exitGroups, original.exitGroups, original.groupValues],
    ["unknown-write", trace.unknownWrites, original.unknownWrites, original.warningValues],
  ] as const) {
    if (rows !== reference || rows.length !== values.length) return false;
    for (const [index, row] of rows.entries()) {
      if (row !== values[index]) return false;
      const bound = exitWindowRows.get(row);
      if (!bound) return false;
      const current = exitWindowIdentity(kind, row);
      if (
        JSON.stringify({ ...current, mergedEntry: undefined, completion: undefined }) !==
          JSON.stringify({ ...bound, mergedEntry: undefined, completion: undefined }) ||
        current.mergedEntry !== bound.mergedEntry ||
        current.completion !== bound.completion
      )
        return false;
    }
  }
  for (const [rows, reference, values] of [
    [trace.failedWrites, original.failedWrites, original.failedValues],
    [trace.zeroCapacityReads, original.zeroCapacityReads, original.zeroValues],
    [trace.unfinishedOperations, original.unfinishedOperations, original.unfinishedValues],
  ] as const) {
    if (rows !== reference || rows.length !== values.length) return false;
    for (const [index, row] of rows.entries()) if (row !== values[index]) return false;
  }
  return true;
}
/** A mutable/serialized forest cannot mint the new historical teardown authority. */
export function requireOriginalNativeExitWindowOwner(
  owner: ReturnType<typeof nativeOwnerTerminalState>,
) {
  const original = exitWindowOwners.get(owner);
  assert.ok(original, "original parsed terminal owner required");
  assert.equal(owner.nativeOwner, original.nativeOwner);
  assert.equal(owner.members, original.members);
  assert.deepEqual(owner.members, original.memberValues);
  for (const [rows, reference, values] of [
    [owner.threadExits, original.threadExits, original.exitValues],
    [owner.exitGroups, original.exitGroups, original.groupValues],
    [owner.unknownWrites, original.unknownWrites, original.warningValues],
    [owner.failedWrites, original.failedWrites, original.failedValues],
    [owner.zeroCapacityReads, original.zeroCapacityReads, original.zeroValues],
    [owner.unfinishedOperations, original.unfinishedOperations, original.unfinishedValues],
  ] as const) {
    assert.equal(rows, reference, "original terminal-state array required");
    assert.equal(rows.length, values.length, "original terminal-state length required");
    for (const [index, row] of rows.entries())
      assert.equal(row, values[index], "original terminal-state row required");
  }
  assert.equal(
    terminalRejectionContents(owner),
    original.rejectionContents,
    "original terminal rejection contents required",
  );
}
export function nativeOwnerTerminalState(
  trace: Awaited<ReturnType<typeof readNativeTrace>>,
  nativeOwner: number,
) {
  const owned = (tid: number) => nativeThreadOwner(trace.threads, tid) === nativeOwner;
  const owner = {
    nativeOwner,
    members: [
      { tid: nativeOwner, parent: null as number | null },
      ...[...trace.threads].filter(([tid]) => owned(tid)).map(([tid, parent]) => ({ tid, parent })),
    ],
    threadExits: trace.threadExits.filter((row) => owned(row.tid)),
    exitGroups: trace.exitGroups.filter((row) => owned(row.tid)),
    unknownWrites: trace.unknownWrites.filter((row) => owned(row.tid)),
    failedWrites: trace.failedWrites.filter((row) => owned(row.tid)),
    zeroCapacityReads: trace.zeroCapacityReads.filter((row) => owned(row.tid)),
    unfinishedOperations: trace.unfinishedOperations.filter((row) => owned(row.tid)),
  };
  if (
    isOriginalExitWindowTrace(trace) &&
    trace.leaders.some((row) => row.pid === nativeOwner && row.lsp)
  )
    exitWindowOwners.set(owner, {
      nativeOwner,
      members: owner.members,
      memberValues: owner.members.map((row) => Object.freeze({ ...row })),
      threadExits: owner.threadExits,
      exitValues: [...owner.threadExits],
      exitGroups: owner.exitGroups,
      groupValues: [...owner.exitGroups],
      unknownWrites: owner.unknownWrites,
      warningValues: [...owner.unknownWrites],
      failedWrites: owner.failedWrites,
      failedValues: [...owner.failedWrites],
      zeroCapacityReads: owner.zeroCapacityReads,
      zeroValues: [...owner.zeroCapacityReads],
      unfinishedOperations: owner.unfinishedOperations,
      unfinishedValues: [...owner.unfinishedOperations],
      rejectionContents: terminalRejectionContents(owner),
    });
  return owner;
}
