import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { stableWatchActor, micros } from "./stable-watcher-boundary.ts";
import {
  requireCompletedBefore,
  requireObservedEntryBefore,
  type NativeTimedObservation,
} from "./native-io.ts";
import { requireOriginalExplicitIoSpan } from "./native-completion-order.ts";
import type { observeTerminalStableStderr } from "./terminal-stderr.ts";

type Args = Parameters<typeof observeTerminalStableStderr>;
const warning = Buffer.from("1 paths ineligible for watching\n");
const cancellation = Buffer.from(
  "errors updating watches: [failed to register file watcher: context canceled failed to register file watcher: context canceled]\n",
);
const one = <T>(values: readonly T[]): T => {
  assert.equal(values.length, 1);
  return values[0]!;
};
const terminalPoint = <T extends { line?: number }>(row: T) => {
  assert.ok(typeof row.line === "number" && Number.isSafeInteger(row.line));
  return { ...row, line: row.line };
};

/** A packet part may order only with the completion parsed from its own merged entry. */
const requireOwnCompletion = (row: NativeTimedObservation) => {
  const entry = row.mergedEntry,
    completion = row.completion?.merged;
  assert.ok(entry && completion, "own merged completion required");
  assert.equal(completion.captureSha256, entry.captureSha256);
  assert.equal(completion.entryLine, entry.line, "completion must belong to its own entry");
  assert.ok(entry.line <= completion.completionLine);
  if (row.completion?.returnedBy?.basis === "explicit-resume") requireOriginalExplicitIoSpan(row);
};

/** Dispatch only; the observer authenticates the complete immutable-before tuple. */
export function matchesPreExitBareWarning(...args: Args): boolean {
  const attempt = args[5].unknownWrites[0],
    group = args[5].exitGroups[0];
  return (
    args[5].unknownWrites.length === 1 &&
    args[5].exitGroups.length === 1 &&
    attempt !== undefined &&
    group !== undefined &&
    (attempt.rawResult === "?" || attempt.rawResult === "? <unavailable>") &&
    micros(attempt.at) < micros(group.at) &&
    Buffer.concat(
      args[3]
        .filter((row) => row.op === "write" && row.fd === 2)
        .map((row) => Buffer.from(row.data)),
    ).equals(warning)
  );
}

/** An owned request entry is observed, but its write completion remains unknown. */
export function observePreExitBareWarning(...args: Args) {
  const [client, server, context, io, eofReads, owner] = args;
  const actor = stableWatchActor(client, server, context, io, eofReads);
  assert.deepEqual(server.slice(-2), [
    {
      jsonrpc: "2.0",
      method: "window/logMessage",
      params: { type: 3, message: `Added new watch: root files for ${actor.config} watcher 6.0` },
    },
    {
      jsonrpc: "2.0",
      method: "window/logMessage",
      params: { type: 3, message: `\t${actor.project}/**/*` },
    },
  ]);
  assert.equal(owner.failedWrites.length, 0);
  assert.equal(owner.zeroCapacityReads.length, 0);
  assert.equal(owner.unfinishedOperations.length, 0);
  const attempt = one(owner.unknownWrites);
  assert.equal(attempt.file, `syscalls.${attempt.tid}`);
  assert.equal(attempt.op, "write");
  assert.equal(attempt.syscall, "write");
  assert.equal(attempt.fd, 2);
  assert.equal(attempt.argumentsComplete, true);
  assert.equal(attempt.iovCount, null);
  assert.equal(attempt.iovecs, null);
  assert.equal(attempt.outcome, "unknown");
  assert.equal(attempt.returnedBytes, null);
  assert.equal(attempt.completion, undefined);
  assert.ok(attempt.rawResult === "?" || attempt.rawResult === "? <unavailable>");
  assert.deepEqual(attempt.data, cancellation);
  assert.equal(attempt.requestedBytes, cancellation.length);
  assert.ok(attempt.mergedEntry);
  const stderr = one(actor.stderr);
  assert.deepEqual(stderr.data, warning);
  assert.ok(stderr.mergedEntry && stderr.completion?.merged);
  requireOriginalExplicitIoSpan(stderr);
  const eof = one(eofReads);
  assert.equal(actor.eof, eof);
  assert.equal(eof.fd, 0);
  assert.equal(eof.tid, stderr.tid);
  assert.equal(stderr.tid, attempt.tid);
  assert.ok(eof.mergedEntry && eof.completion?.merged);
  if (eof.completion.returnedBy?.basis === "explicit-resume") requireOriginalExplicitIoSpan(eof);
  else {
    const bound = eof.completion.returnedBy;
    assert.ok(bound);
    assert.equal(eof.completion.returnedAt, null);
    assert.equal(bound.basis, "next-same-thread-event");
    assert.equal(bound.line, stderr.startedLine ?? stderr.line);
    assert.equal(bound.at, stderr.at);
  }

  const members = new Map(owner.members.map((row) => [row.tid, row.parent]));
  assert.equal(members.size, owner.members.length);
  assert.ok(Number.isSafeInteger(owner.nativeOwner) && owner.nativeOwner > 0);
  assert.equal(members.get(owner.nativeOwner), null);
  for (const tid of members.keys()) {
    assert.ok(Number.isSafeInteger(tid) && tid > 0);
    const seen = new Set<number>();
    let current = tid;
    while (current !== owner.nativeOwner) {
      assert.ok(!seen.has(current));
      seen.add(current);
      const parent = members.get(current);
      assert.ok(typeof parent === "number" && members.has(parent));
      current = parent;
    }
  }
  const exits = new Map(owner.threadExits.map((row) => [row.tid, row]));
  assert.equal(exits.size, owner.threadExits.length);
  assert.deepEqual(
    [...exits.keys()].toSorted((a, b) => a - b),
    [...members.keys()].toSorted((a, b) => a - b),
  );
  const group = terminalPoint(one(owner.exitGroups));
  assert.ok(members.has(group.tid) && group.mergedEntry);
  assert.equal(group.code, 0);
  assert.equal(group.rawResult, "?");
  for (const exit of exits.values()) {
    assert.ok(exit.mergedEntry);
    assert.equal(exit.code, 0);
    assert.ok(micros(group.at) < micros(exit.at));
    requireObservedEntryBefore(group, terminalPoint(exit));
  }
  for (const row of io) {
    assert.ok(members.has(row.tid) && row.mergedEntry && row.completion?.merged);
    assert.ok("file" in row);
    assert.equal(row.file, `syscalls.${row.tid}`);
    requireCompletedBefore(row, terminalPoint(exits.get(row.tid)!));
  }
  assert.ok(members.has(attempt.tid));
  requireCompletedBefore(eof, stderr);
  requireCompletedBefore(stderr, attempt);
  requireObservedEntryBefore(attempt, group);
  requireObservedEntryBefore(group, terminalPoint(exits.get(attempt.tid)!));
  assert.ok(micros(eof.at) < micros(stderr.at) && micros(stderr.at) < micros(attempt.at));
  assert.ok(micros(attempt.at) < micros(group.at));
  for (const packet of actor.output.slice(-2))
    for (const part of packet.parts) {
      requireOwnCompletion(part);
      requireCompletedBefore(part, stderr);
    }
  assert.ok(
    isDeepStrictEqual(Buffer.concat(actor.stderr.map((row) => Buffer.from(row.data))), warning),
  );
  return {
    schema: "vize.nativeStableWatcher.preExitBareWarningAttempt.v1",
    kind: "pre-exit-bare-warning-attempt" as const,
    context,
    nativeQualification: false,
    candidateFunctionalPass: false,
    lifecyclePass: false,
    registrationPass: false,
    observedRootRegistrationAcknowledged: true,
    stderrOutputComplete: false,
    rawIOComplete: false,
    nativeOwner: owner.nativeOwner,
    nativeOwnerSourceRows: owner,
    clientPackets: client,
    serverPackets: server,
    sourceIoRows: io,
    nativeStdinEof: eof,
    completedStderr: {
      bytes: warning.length,
      sha256: createHash("sha256").update(warning).digest("hex"),
      hex: warning.toString("hex"),
    },
    attemptedCancellation: attempt,
    exitGroupRequestEntry: group,
    scope:
      "Immutable-before observation only: one completed bare warning and one exact cancellation write request before the exit request. The cancellation result remains unknown; no native, functional, registration or lifecycle qualification.",
  };
}
