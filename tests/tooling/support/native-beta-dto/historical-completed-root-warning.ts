import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { HistoricalWarningArgs as Args } from "./historical-inflight-transcript.ts";
import { historicalRootWarning } from "./historical-root-watch-warning.ts";
import { verifyNativeRelations } from "./stable-watcher-boundary.ts";
import {
  compareNativeCompletionOrder,
  requireCompletedBefore,
  requireObservedEntryBefore,
} from "./native-io.ts";
import { micros, timedPackets } from "./stable-watcher-timing.ts";
import { requireExitTeardownUnfinished } from "./exit-teardown.ts";

const one = <T>(rows: readonly T[]): T => {
  assert.equal(rows.length, 1);
  return rows[0]!;
};
function object(value: unknown): Record<string, unknown> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
  return Object.fromEntries(Object.entries(value));
}

/** A distinct immutable-before refusal: the root watcher has no received ACK. */
export function observeCompletedRootWarning(...args: Args) {
  const [client, server, context, io, eofReads, owner, api] = args;
  const relation = verifyNativeRelations(client, server, context);
  assert(relation && relation.boundary === "historical-root-files");
  assert.equal(verifyNativeRelations(api.client, api.server, context), null);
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
  const calls = client.map(object).filter((row) => "id" in row && "method" in row);
  assert.deepEqual(
    calls.map((row) => row.method),
    ["initialize", "custom/initializeAPISession", "custom/projectInfo", "shutdown"],
  );
  assert.equal(
    client.map(object).some((row) => row.method === "exit"),
    false,
  );
  const config = object(relation.projectInfoAck.result).configFilePath;
  assert(typeof config === "string");
  const root = config.slice(0, -"/tsconfig.json".length);
  assert.equal(config, `${root}/tsconfig.json`);
  assert.deepEqual(
    api.client.map((row) => object(row).method),
    ["initialize", "parseConfigFile"],
  );
  assert.equal(object(api.client[0]).params, null);
  assert.deepEqual(object(api.client[1]).params, {
    file: `${root}/node_modules/.vize/corsa-overlay/tsconfig.json`,
  });
  assert.equal(api.server.length, 2);
  assert.equal(api.precedingNonProtocolBytes, 5);
  const registrations = server.map(object).filter((row) => "id" in row && "method" in row);
  assert.equal(registrations.length, 2);
  const configuration = one(registrations.filter((row) => row.id !== relation.request.id));
  assert.deepEqual(configuration.params, {
    registrations: [
      {
        id: "typescript-config-watch-id",
        method: "workspace/didChangeConfiguration",
        registerOptions: { section: ["js/ts", "typescript", "javascript", "editor"] },
      },
    ],
  });
  const configurationIndex = server.findIndex((row) => isDeepStrictEqual(row, configuration));
  assert(configurationIndex >= 0 && configurationIndex < relation.shutdownAckIndex);
  const locate = (rows: typeof input, packet: unknown) =>
    one(rows.filter((row) => isDeepStrictEqual(row.packet, packet)));
  const watcher = locate(output, relation.request),
    shutdown = locate(output, relation.shutdownAck);
  const warning = one(io.filter((row) => row.op === "write" && row.fd === 2));
  assert.deepEqual(Buffer.from(warning.data), historicalRootWarning);
  assert(warning.completion && warning.completion.returnedAt);
  assert.equal(warning.completion.returnedBy?.basis, "explicit-resume");
  assert.equal(warning.completion.returnedBy.at, warning.completion.returnedAt);
  assert.equal(warning.completion.returnedBy.line, warning.line);
  assert(typeof warning.startedLine === "number" && warning.startedLine < warning.line);
  assert.equal(owner.unknownWrites.length, 0);
  assert.equal(owner.failedWrites.length, 0);
  assert.equal(owner.zeroCapacityReads.length, 0);
  const members = new Map(owner.members.map((row) => [row.tid, row.parent]));
  assert.equal(members.size, owner.members.length);
  assert.equal(members.get(owner.nativeOwner), null);
  for (const tid of members.keys()) {
    const seen = new Set<number>();
    let current = tid;
    while (current !== owner.nativeOwner) {
      assert.equal(seen.has(current), false);
      seen.add(current);
      const parent = members.get(current);
      assert(typeof parent === "number" && members.has(parent));
      current = parent;
    }
  }
  const exits = new Map(owner.threadExits.map((row) => [row.tid, row]));
  assert.equal(exits.size, owner.threadExits.length);
  assert.deepEqual(
    [...exits.keys()].sort((a, b) => a - b),
    [...members.keys()].sort((a, b) => a - b),
  );
  const group = one(owner.exitGroups);
  assert.equal(group.code, 0);
  assert.equal(group.rawResult, "?");
  assert(members.has(group.tid) && group.tid !== warning.tid);
  assert(typeof group.line === "number" && Number.isSafeInteger(group.line));
  for (const exit of exits.values()) {
    assert.equal(exit.code, 0);
    assert(typeof exit.line === "number" && Number.isSafeInteger(exit.line));
    assert(micros(group.at) < micros(exit.at));
    requireObservedEntryBefore(
      group as typeof exit & { line: number },
      exit as typeof exit & { line: number },
    );
  }
  for (const row of io) {
    assert(members.has(row.tid));
    const exit = exits.get(row.tid)!;
    assert(micros(row.at) < micros(exit.at));
    requireCompletedBefore(row, exit as typeof exit & { line: number });
  }
  requireExitTeardownUnfinished(owner);
  const eof = one(eofReads);
  assert.equal(eof.fd, 0);
  assert(members.has(eof.tid));
  assert(eof.completion?.returnedAt && eof.completion.returnedBy?.basis === "explicit-resume");
  assert.equal(eof.completion.returnedBy.at, eof.completion.returnedAt);
  assert.equal(eof.completion.returnedBy.line, eof.line);
  assert.notEqual(eof.tid, warning.tid);
  assert(micros(eof.at) < micros(eof.completion.returnedAt));
  assert(micros(eof.completion.returnedAt) < micros(warning.at));
  for (const part of [...shutdown.parts, ...watcher.parts]) {
    requireObservedEntryBefore(eof, part);
    assert(compareNativeCompletionOrder(part, eof) < 0);
  }
  requireCompletedBefore(eof, warning);
  for (const part of watcher.parts) requireCompletedBefore(part, warning);
  requireObservedEntryBefore(warning, group as typeof group & { line: number });
  assert(micros(warning.at) < micros(group.at));
  assert(micros(group.at) < micros(warning.completion.returnedAt));
  const completion = warning.completion.merged,
    groupEntry = group.mergedEntry;
  assert(completion && groupEntry && warning.mergedEntry);
  assert.equal(completion.captureSha256, groupEntry.captureSha256);
  assert.equal(completion.entryLine, warning.mergedEntry.line);
  assert(completion.entryLine < groupEntry.line && groupEntry.line < completion.completionLine);
  return {
    schema: "vize.nativeStableWatcher.completedUnacknowledgedRootWarning.v1",
    kind: "completed-root-warning-without-received-ack" as const,
    context,
    nativeQualification: false,
    candidateFunctionalPass: false,
    lifecyclePass: false,
    registrationPass: false,
    observedRootRegistrationAcknowledged: false,
    stderrOutputComplete: true,
    rawIOComplete: false,
    nativeOwner: owner.nativeOwner,
    nativeOwnerSourceRows: owner,
    clientPackets: client,
    serverPackets: server,
    api,
    sourceIoRows: io,
    nativeStdinEof: eof,
    shutdownAndRootWatchDuringEof: true,
    exitGroupRequestEntry: group,
    warningWrite: warning,
    completedStderr: {
      bytes: historicalRootWarning.length,
      sha256: createHash("sha256").update(historicalRootWarning).digest("hex"),
      hex: historicalRootWarning.toString("hex"),
    },
    scope:
      "Immutable-before refusal with source-provided actor rows: no received root-watch ACK; the complete warning write overlaps exit_group entry. No native, functional, registration, whole-trace or lifecycle qualification.",
  };
}
