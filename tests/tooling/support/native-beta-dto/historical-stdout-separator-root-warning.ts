import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  historicalWarningTranscript,
  type HistoricalWarningArgs as Args,
} from "./historical-inflight-transcript.ts";
import { historicalRootWarning } from "./historical-root-watch-warning.ts";
import { stableWatchActor } from "./stable-watcher-boundary.ts";
import {
  requireCompletedBefore,
  requireObservedEntryBefore,
  type NativeTimedObservation,
} from "./native-io.ts";
import { micros } from "./stable-watcher-timing.ts";
import { requireOriginalExplicitIoSpan } from "./native-completion-order.ts";

const completedWarning = historicalRootWarning;
export function matchesCompletedStdoutSeparatorRootWarning(
  bytes: Buffer,
  server: readonly unknown[],
) {
  if (!bytes.equals(completedWarning)) return false;
  const header = server.at(-3);
  if (!header || typeof header !== "object" || Array.isArray(header)) return false;
  const params: unknown = Reflect.get(header, "params");
  if (!params || typeof params !== "object" || Array.isArray(params)) return false;
  const message: unknown = Reflect.get(params, "message");
  if (typeof message !== "string") return false;
  const root =
    /^Added new watch: root files for (\/tmp\/[^\r\n]+)\/tsconfig\.json watcher 6\.0$/u.exec(
      message,
    )?.[1];
  return (
    root !== undefined &&
    isDeepStrictEqual(server.slice(-3), [
      { jsonrpc: "2.0", method: "window/logMessage", params: { type: 3, message } },
      {
        jsonrpc: "2.0",
        method: "window/logMessage",
        params: { type: 3, message: `\t${root}/**/*` },
      },
      { jsonrpc: "2.0", method: "window/logMessage", params: { type: 3, message: "" } },
    ])
  );
}

const one = <T>(rows: readonly T[]): T => {
  assert.equal(rows.length, 1);
  return rows[0]!;
};
function terminalPoint<T extends { tid: number; at: string; line?: number }>(row: T) {
  assert.ok(typeof row.line === "number" && Number.isSafeInteger(row.line));
  return { ...row, line: row.line };
}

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

/** A complete immutable-before observation, never native or lifecycle qualification. */
export function observeCompletedStdoutSeparatorRootWarning(...args: Args) {
  const [client, server, context, io, eofReads, owner, api] = args;
  const proof = historicalWarningTranscript(client, server, context, api, "required");
  const actor = stableWatchActor(client, server, context, io, eofReads);
  const eof = one(eofReads);
  assert.equal(eof.fd, 0);
  assert.equal(actor.eof, eof);
  assert.equal(api.precedingNonProtocolBytes, 5);
  assert.ok(proof.watchLog);
  assert.deepEqual(server.at(-3), proof.watchLog);
  assert.deepEqual(server.slice(-2), [
    {
      jsonrpc: "2.0",
      method: "window/logMessage",
      params: { type: 3, message: `\t${proof.root}/**/*` },
    },
    { jsonrpc: "2.0", method: "window/logMessage", params: { type: 3, message: "" } },
  ]);
  assert.ok(server.indexOf(proof.shutdownAck) < server.length - 1);
  assert.equal(server.filter((packet) => isDeepStrictEqual(packet, proof.watchLog)).length, 1);
  assert.equal(
    server.some((packet) =>
      isDeepStrictEqual(packet, {
        jsonrpc: "2.0",
        method: "window/logMessage",
        params: { type: 3, message: `\t${proof.root}/**/*` },
      }),
    ),
    true,
  );
  const stderr = actor.stderr;
  assert.equal(stderr.length, 1);
  assert.deepEqual(
    stderr.map((row) => row.data),
    [historicalRootWarning],
  );
  assert.ok(
    matchesCompletedStdoutSeparatorRootWarning(
      Buffer.concat(stderr.map((row) => row.data)),
      server,
    ),
  );
  for (const rows of [
    owner.unknownWrites,
    owner.failedWrites,
    owner.zeroCapacityReads,
    owner.unfinishedOperations,
  ])
    assert.equal(rows.length, 0);

  assert.ok(Number.isSafeInteger(owner.nativeOwner) && owner.nativeOwner > 0);
  const members = new Map(owner.members.map((row) => [row.tid, row.parent]));
  assert.equal(members.size, owner.members.length);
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
    [...exits.keys()].sort((a, b) => a - b),
    [...members.keys()].sort((a, b) => a - b),
  );
  const group = terminalPoint(one(owner.exitGroups));
  assert.ok(members.has(group.tid) && group.mergedEntry);
  assert.equal(group.code, 0);
  assert.equal(group.rawResult, "?");
  for (const exit of exits.values()) {
    assert.equal(exit.code, 0);
    assert.ok(exit.mergedEntry);
    assert.ok(micros(group.at) < micros(exit.at));
    requireObservedEntryBefore(group, terminalPoint(exit));
  }
  for (const row of io) {
    assert.ok(members.has(row.tid));
    assert.ok("file" in row);
    assert.equal(row.file, `syscalls.${row.tid}`);
    const exit = exits.get(row.tid)!;
    assert.ok(row.mergedEntry && row.completion?.merged);
    assert.ok(micros(row.at) < micros(exit.at));
    requireCompletedBefore(row, terminalPoint(exit));
  }
  for (const row of [actor.eof, ...stderr]) {
    requireOriginalExplicitIoSpan(row);
    assert.ok(members.has(row.tid));
    assert.ok(row.mergedEntry && row.completion?.merged);
    assert.ok(typeof row.startedLine === "number" && row.startedLine < row.line);
    assert.ok(row.completion.returnedAt && row.completion.returnedBy);
    assert.equal(row.completion.returnedBy.basis, "explicit-resume");
    assert.equal(row.completion.returnedBy.at, row.completion.returnedAt);
    assert.equal(row.completion.returnedBy.line, row.line);
    assert.ok(micros(row.at) < micros(row.completion.returnedAt));
  }
  requireCompletedBefore(actor.eof, stderr[0]!);
  requireCompletedBefore(stderr[0]!, group);
  for (const packet of actor.output.slice(-3))
    for (const part of packet.parts) {
      requireOwnCompletion(part);
      requireCompletedBefore(part, stderr[0]!);
    }

  return {
    schema: "vize.nativeStableWatcher.completedStdoutSeparatorRootWarning.v1",
    kind: "completed-stdout-separator-root-warning" as const,
    context,
    nativeQualification: false,
    candidateFunctionalPass: false,
    lifecyclePass: false,
    registrationPass: false,
    observedRootRegistrationAcknowledged: true,
    stderrOutputComplete: true,
    rawIOComplete: true,
    nativeOwner: owner.nativeOwner,
    nativeOwnerSourceRows: owner,
    clientPackets: client,
    serverPackets: server,
    api,
    sourceIoRows: io,
    nativeStdinEof: actor.eof,
    stderrWrites: stderr,
    exitGroupRequestEntry: group,
    completedStderr: {
      bytes: completedWarning.length,
      sha256: createHash("sha256").update(completedWarning).digest("hex"),
      hex: completedWarning.toString("hex"),
    },
    scope:
      "Immutable-before observation only: complete owned channels, acknowledged root watcher, the full three-packet stdout root log and one explicitly completed stderr write after EOF and before exit request. No cancellation, native, functional, registration or lifecycle credit.",
  };
}
