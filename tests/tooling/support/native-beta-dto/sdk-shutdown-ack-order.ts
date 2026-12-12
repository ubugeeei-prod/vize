import assert from "node:assert/strict";
import type { HistoricalWarningArgs as Args } from "./historical-inflight-transcript.ts";
import {
  compareNativeCompletionOrder,
  requireCompletedBefore,
  type NativeTimedObservation,
} from "./native-io.ts";
import { requireOriginalExplicitIoSpan } from "./native-completion-order.ts";
import { micros } from "./stable-watcher-timing.ts";

/** Routing only; the original observer still authenticates its explicit endpoints. */
export function isOriginalShutdownAckOverlap(
  parts: readonly NativeTimedObservation[],
  eof: Args[4][number],
) {
  const ack = parts[0],
    a = ack?.completion?.merged,
    e = eof.completion?.merged,
    start = eof.mergedEntry;
  return (
    parts.length === 1 &&
    ack?.completion?.returnedBy?.basis === "explicit-resume" &&
    eof.completion?.returnedBy?.basis === "explicit-resume" &&
    !!a &&
    !!e &&
    !!start &&
    a.entryLine < start.line &&
    start.line < a.completionLine &&
    a.completionLine < e.completionLine
  );
}

export function requireOwnedCompletedPart(
  part: NativeTimedObservation,
  io: Args[3],
  owner: Args[5],
) {
  const sources = io.filter((row) => row.tid === part.tid && row.line === part.line);
  assert.equal(sources.length, 1, "one original packet-part write required");
  const source = sources[0]!;
  assert.equal(source.op, "write");
  assert.equal(source.fd, 1);
  for (const key of ["at", "startedLine", "completion", "mergedEntry"] as const)
    assert.equal(part[key], source[key], "packet part must retain its original source endpoint");
  const entry = part.mergedEntry,
    completion = part.completion;
  assert.ok(entry && completion?.merged);
  assert.equal(completion.merged.captureSha256, entry.captureSha256);
  assert.equal(completion.merged.entryLine, entry.line);
  assert.ok(entry.line <= completion.merged.completionLine);
  const exits = owner.threadExits.filter((row) => row.tid === part.tid);
  assert.equal(exits.length, 1);
  const exit = exits[0]!;
  assert.ok(typeof exit.line === "number" && Number.isSafeInteger(exit.line));
  requireCompletedBefore(part, { ...exit, line: exit.line });
  if (completion.returnedBy?.basis === "explicit-resume") requireOriginalExplicitIoSpan(part);
  else {
    const bound = completion.returnedBy;
    assert.equal(completion.returnedAt, null);
    assert.equal(part.startedLine ?? part.line, part.line);
    assert.equal(completion.merged.entryLine, completion.merged.completionLine);
    // A parser bound may name a non-I/O event outside this DTO. Retain it
    // without deriving an exact return time; order uses the authenticated
    // completed-row point and the original EOF span instead.
    if (bound) {
      assert.equal(bound.basis, "next-same-thread-event");
      assert.ok(bound.line > part.line && micros(part.at) <= micros(bound.at));
    }
  }
  return source;
}

/** Record only the observed completion position; an implicit ACK has no invented return time. */
export function observeShutdownAckEofOrder(
  parts: readonly NativeTimedObservation[],
  eof: Args[4][number],
  io: Args[3],
  owner: Args[5],
) {
  assert.ok(parts.length > 0);
  requireOriginalExplicitIoSpan(eof);
  assert.equal(eof.fd, 0);
  const writes = parts.map((part) => requireOwnedCompletedPart(part, io, owner));
  const last = [...parts].sort(compareNativeCompletionOrder).at(-1)!;
  const completed = last.completion!.merged!,
    started = eof.mergedEntry!;
  assert.equal(completed.captureSha256, started.captureSha256);
  assert.notEqual(
    completed.completionLine,
    started.line,
    "distinct ACK completion and EOF entry required",
  );
  const order = compareNativeCompletionOrder(last, eof);
  assert.notEqual(order, 0, "distinct ACK and EOF completion observations required");
  let position: "before-eof-entry" | "during-eof-read" | "after-eof-completion";
  if (completed.completionLine < started.line) {
    requireCompletedBefore(last, eof);
    position = "before-eof-entry";
  } else position = order < 0 ? "during-eof-read" : "after-eof-completion";
  return {
    kind: "observed-shutdown-ack-eof-order" as const,
    ackCompletionPosition: position,
    ackParts: parts,
    ackWrites: writes,
    stdinEof: eof,
    exactAckReturnTimes: parts.map((part) => part.completion!.returnedAt),
    nativeQualification: false,
    lifecyclePass: false,
    registrationPass: false,
  };
}
