import assert from "node:assert/strict";
import type { NativeExitGroup, UnknownNativeWrite, nativeOwnerTerminalState } from "./native-io.ts";
import {
  requireOriginalNativeExitWindowOwner,
  requireOriginalNativeExitWindowRow,
} from "./native-io.ts";
import { requireObservedEntryBefore } from "./native-completion-order.ts";
import { requireExitTeardownUnfinished } from "./exit-teardown.ts";

type Owner = ReturnType<typeof nativeOwnerTerminalState>;

/** A sibling may enter a syscall during exit_group teardown; its result stays unknown. */
export function observeOwnedSiblingWarningWindow(
  owner: Owner,
  warning: UnknownNativeWrite,
  request: NativeExitGroup,
) {
  requireOriginalNativeExitWindowOwner(owner);
  assert.equal(owner.failedWrites.length, 0);
  assert.equal(owner.zeroCapacityReads.length, 0);
  requireExitTeardownUnfinished(owner);
  assert.equal(owner.exitGroups.length, 1);
  assert.equal(owner.exitGroups[0], request);
  assert.equal(owner.unknownWrites.length, 1);
  assert.equal(owner.unknownWrites[0], warning);
  assert.notEqual(warning.tid, request.tid, "sibling teardown requires distinct threads");
  assert.equal(request.code, 0);
  assert.equal(request.rawResult, "?");
  assert.equal(warning.rawResult, "?");
  assert.equal(warning.returnedBytes, null);
  assert.equal(warning.completion, undefined);
  const members = new Map(owner.members.map((row) => [row.tid, row.parent]));
  assert.equal(members.size, owner.members.length);
  assert.equal(members.get(owner.nativeOwner), null);
  for (const tid of members.keys()) {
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
  assert.ok(members.has(warning.tid) && members.has(request.tid));
  const exits = new Map(owner.threadExits.map((row) => [row.tid, row]));
  assert.equal(exits.size, owner.threadExits.length);
  assert.deepEqual(
    [...exits.keys()].sort((a, b) => a - b),
    [...members.keys()].sort((a, b) => a - b),
  );
  const group = requireOriginalNativeExitWindowRow("exit-group", request);
  const attempt = requireOriginalNativeExitWindowRow("unknown-write", warning);
  requireObservedEntryBefore(group, attempt);
  for (const exit of exits.values()) {
    assert.equal(exit.code, 0);
    requireObservedEntryBefore(group, requireOriginalNativeExitWindowRow("thread-exit", exit));
  }
  const warningExit = exits.get(warning.tid),
    initiatorExit = exits.get(request.tid);
  assert.ok(warningExit && initiatorExit);
  requireObservedEntryBefore(
    attempt,
    requireOriginalNativeExitWindowRow("thread-exit", warningExit),
  );
  requireObservedEntryBefore(
    attempt,
    requireOriginalNativeExitWindowRow("thread-exit", initiatorExit),
  );
  return {
    kind: "owned-sibling-warning-during-exit-teardown" as const,
    exitGroupRequestEntry: request,
    warningEntry: warning,
    warningThreadExit: warningExit,
    exitGroupThreadExit: initiatorExit,
    returnedBytes: null,
    deliveredBytes: null,
    actualUnknownReturnTime: null,
    nativeQualification: false as const,
    lifecyclePass: false as const,
    registrationPass: false as const,
  };
}
