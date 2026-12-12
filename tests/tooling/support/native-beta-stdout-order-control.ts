import assert from "node:assert/strict";
import {
  registerExplicitIoSpan,
  registerMergedCompletion,
  type NativeTimedObservation,
} from "./native-beta-dto/native-completion-order.ts";

/** Synthetic negative control only: no original capture or executable receipt is emitted. */
export function delayStdoutCompletion(row: NativeTimedObservation, later: NativeTimedObservation) {
  const entry = row.mergedEntry,
    completed = later.completion;
  assert.ok(entry && completed?.merged && completed.returnedAt);
  assert.equal(entry.captureSha256, completed.merged.captureSha256);
  assert.ok(entry.line < completed.merged.completionLine);
  const merged = Object.freeze({
    captureSha256: entry.captureSha256,
    entryLine: entry.line,
    completionLine: completed.merged.completionLine,
  });
  registerMergedCompletion(merged);
  // Model an explicitly resumed write in this synthetic ordering control.
  row.startedLine = row.line - 1;
  row.completion = {
    returnedAt: completed.returnedAt,
    returnedBy: { at: completed.returnedAt, line: row.line, basis: "explicit-resume" },
    merged,
  };
  registerExplicitIoSpan(row);
}
