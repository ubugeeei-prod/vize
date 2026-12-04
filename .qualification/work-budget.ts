/** One job-anchored work window; the remaining ten minutes belong to evidence packaging. */
import assert from "node:assert/strict";
export const WORK_BUDGET_ENV = "CANON_KEY_WORK_DEADLINE_MS";
export function workDeadlineMs(): number {
  const deadline = Number(process.env[WORK_BUDGET_ENV]);
  assert(Number.isSafeInteger(deadline) && deadline > 0, "job-anchored work deadline required");
  return deadline;
}
export function requireLaunchBudget(
  boundMs: number,
  phase: string,
  captureAllowanceMs = 10_000,
): void {
  assert(Number.isSafeInteger(boundMs) && boundMs > 0);
  assert(Number.isSafeInteger(captureAllowanceMs) && captureAllowanceMs >= 0);
  assert(
    workDeadlineMs() - Date.now() >= boundMs + captureAllowanceMs,
    `${phase}: insufficient fixed work budget before launch; keep partial evidence and archive reserve`,
  );
}
