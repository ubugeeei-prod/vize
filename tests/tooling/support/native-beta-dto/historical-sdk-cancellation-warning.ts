import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  historicalSdkWarningTranscript,
  type HistoricalWarningArgs as Args,
} from "./historical-inflight-transcript.ts";
import { verifyNativeRelations } from "./stable-watcher-boundary.ts";
import { micros, timedPackets } from "./stable-watcher-timing.ts";
import {
  requireCompletedBefore,
  requireObservedEntryBefore,
  type NativeTimedObservation,
} from "./native-io.ts";
import { requireOriginalExplicitIoSpan } from "./native-completion-order.ts";
import { requireExitTeardownUnfinished } from "./exit-teardown.ts";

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

/** Dispatch only; the whole tuple and the distinct SDK refusal remain mandatory. */
export function matchesSdkCancellationWarning(...args: Args): boolean {
  return (
    args[5].unknownWrites.length === 1 &&
    args[5].unknownWrites[0]?.requestedBytes === cancellation.length &&
    verifyNativeRelations(args[0], args[1], args[2])?.boundary === "post-shutdown-sdk-program-files"
  );
}

/** An unanswered SDK registration and an unknown write never become completed shutdown. */
export function observeSdkCancellationWarning(...args: Args) {
  const [client, server, context, io, eofReads, owner, api] = args;
  const proof = historicalSdkWarningTranscript(client, server, context, api, "required");
  assert.equal(api.precedingNonProtocolBytes, 5);
  assert.ok(proof.postShutdownSdkObservation && proof.watchLog);
  assert.deepEqual(server.slice(-4), [
    proof.watchLog,
    {
      jsonrpc: "2.0",
      method: "window/logMessage",
      params: { type: 3, message: `\t${proof.root}/**/*` },
    },
    { jsonrpc: "2.0", method: "window/logMessage", params: { type: 3, message: "" } },
    proof.postShutdownSdkObservation.request,
  ]);
  const input = timedPackets(io, "read", 0),
    output = timedPackets(io, "write", 1);
  assert.deepEqual(
    input.map((row) => row.packet),
    client,
  );
  assert.deepEqual(
    output.map((row) => row.packet),
    server,
  );
  const locate = (rows: typeof input, packet: unknown) =>
    one(rows.filter((row) => isDeepStrictEqual(row.packet, packet)));
  const rootAck = locate(input, proof.watcherAck),
    shutdownAck = locate(output, proof.shutdownAck),
    sdkRequest = locate(output, proof.postShutdownSdkObservation.request);
  assert.equal(owner.failedWrites.length, 0);
  assert.equal(owner.zeroCapacityReads.length, 0);
  requireExitTeardownUnfinished(owner);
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
  assert.equal(attempt.rawResult, "?");
  assert.equal(attempt.completion, undefined);
  assert.deepEqual(attempt.data, cancellation);
  assert.equal(attempt.requestedBytes, cancellation.length);
  assert.ok(attempt.mergedEntry);
  const stderr = one(io.filter((row) => row.op === "write" && row.fd === 2));
  assert.deepEqual(stderr.data, warning);
  const eof = one(eofReads);
  assert.equal(eof.fd, 0);
  assert.equal(eof.tid, stderr.tid);
  assert.equal(stderr.tid, attempt.tid);
  for (const row of [eof, stderr]) {
    requireOriginalExplicitIoSpan(row);
    assert.ok(
      row.mergedEntry &&
        row.completion?.merged &&
        row.completion.returnedAt &&
        row.completion.returnedBy,
    );
    assert.equal(row.completion.returnedBy?.basis, "explicit-resume");
    assert.equal(row.completion.returnedBy.at, row.completion.returnedAt);
    assert.equal(row.completion.returnedBy.line, row.line);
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
  // Every syscall owns a distinct merged line; a borrowed point collides with its actual owner.
  const entry = attempt.mergedEntry;
  assert.ok(entry);
  for (const row of [...owner.exitGroups, ...owner.threadExits, ...io, ...eofReads]) {
    assert.ok(row.mergedEntry);
    assert.ok(
      row.mergedEntry.captureSha256 !== entry.captureSha256 || row.mergedEntry.line !== entry.line,
      "cancellation entry must belong to its own syscall",
    );
  }
  for (const part of [...rootAck.parts, ...shutdownAck.parts]) requireCompletedBefore(part, eof);
  for (const part of sdkRequest.parts) {
    requireOwnCompletion(part);
    requireCompletedBefore(part, stderr);
  }
  requireCompletedBefore(eof, stderr);
  requireCompletedBefore(stderr, group);
  requireObservedEntryBefore(group, attempt);
  requireObservedEntryBefore(attempt, terminalPoint(exits.get(attempt.tid)!));
  assert.ok(micros(eof.at) < micros(stderr.at) && micros(stderr.at) < micros(group.at));
  assert.ok(micros(group.at) < micros(attempt.at));
  return {
    schema: "vize.nativeStableWatcher.unansweredSdkCancellationAttempt.v1",
    kind: "unanswered-sdk-cancellation-attempt" as const,
    context,
    api,
    nativeQualification: false,
    candidateFunctionalPass: false,
    lifecyclePass: false,
    registrationPass: false,
    observedRootRegistrationAcknowledged: true,
    observedSdkRegistrationAcknowledged: false,
    stderrOutputComplete: false,
    rawIOComplete: false,
    nativeOwner: owner.nativeOwner,
    nativeOwnerSourceRows: owner,
    clientPackets: client,
    serverPackets: server,
    sourceIoRows: io,
    nativeStdinEof: eof,
    unansweredSdkRegistration: proof.postShutdownSdkObservation,
    completedStderr: {
      bytes: warning.length,
      sha256: createHash("sha256").update(warning).digest("hex"),
      hex: warning.toString("hex"),
    },
    attemptedCancellation: attempt,
    exitGroupRequestEntry: group,
    scope:
      "Immutable-before observation only: root ACK, unanswered SDK registration, completed bare warning and a cancellation request after the exit request. Its write result stays unknown. No native, functional, registration or lifecycle qualification.",
  };
}
