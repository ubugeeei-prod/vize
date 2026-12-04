/** One append-only deadline witness after final-status fsync; command exit stays authoritative. */
import path from "node:path";
import { requireThat, save } from "./capture-callable-props-source.ts";
import type { CaptureDeadline } from "./capture-callable-props-process.ts";

export function saveFinalDeadlineStatus(
  output: string,
  deadline: CaptureDeadline,
  failures: string[],
): void {
  save(path.join(output, "final-status.json"), {
    status: failures.length ? "FAIL" : "OBSERVED",
    failures,
    qualified: false,
    callerDeadlineEpochMs: deadline.epochMs,
  });
  const remainingMsAtCheck = deadline.remainingMs();
  if (remainingMsAtCheck <= 0) failures.push("capture-deadline-exceeded-after-final-status");
  const witness = {
    schema: "vize.callablePropsFinalDeadlineWitness.v1",
    phase: "after-final-status-fsync-before-witness-write",
    checkedAtEpochMs: Date.now(),
    callerDeadlineEpochMs: deadline.epochMs,
    remainingMsAtCheck,
    deadlineExceededAtCheck: remainingMsAtCheck <= 0,
    failuresAtCheck: [...failures],
    previousStatusFile: "final-status.json",
    terminalCommandExitRequired: true,
    qualified: false,
  };
  // Exactly one bounded record, no deadline extension, history rewrite or retry loop.
  requireThat(
    Buffer.byteLength(JSON.stringify(witness, null, 2) + "\n") <= 131_072,
    "final-deadline-witness-byte-limit",
  );
  try {
    save(path.join(output, "final-deadline-witness.json"), witness);
  } catch {
    failures.push("final-deadline-witness-save-failed");
  }
  // The witness is explicitly a pre-write observation, never a terminal PASS.
  if (deadline.remainingMs() <= 0)
    failures.push("capture-deadline-exceeded-after-final-deadline-witness");
}
