/** Original GNU work/TERM/grace policy, with a separate outer observer envelope. */
import assert from "node:assert/strict";
export interface SupervisorEnvelope {
  workTimeoutSeconds: number;
  nativeKillGraceSeconds: 2;
  observerStartupSeconds: 3;
  observerMaximumPayloadMs: number;
  outerInterruptionIsObservationHold: true;
}
export function nativeSupervisor(
  command: [string, ...string[]],
  workTimeoutSeconds: number,
): {
  command: [string, ...string[]];
  envelope: SupervisorEnvelope;
} {
  assert.ok(Number.isSafeInteger(workTimeoutSeconds) && workTimeoutSeconds > 0);
  const envelope: SupervisorEnvelope = {
    workTimeoutSeconds,
    nativeKillGraceSeconds: 2,
    observerStartupSeconds: 3,
    observerMaximumPayloadMs: (workTimeoutSeconds + 2 + 3) * 1000,
    outerInterruptionIsObservationHold: true,
  };
  assert.ok(Number.isSafeInteger(envelope.observerMaximumPayloadMs));
  return {
    command: [
      "/usr/bin/timeout",
      "--foreground",
      "--signal=TERM",
      "--kill-after=2s",
      `${workTimeoutSeconds}s`,
      ...command,
    ],
    envelope,
  };
}
