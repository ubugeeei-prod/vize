/** Fixed first-step job deadlines. Archive work cannot consume the upload reserve. */
import assert from "node:assert/strict";
export const WORK_BUDGET_ENV = "TSRX_OBSERVER_WORK_DEADLINE_MS";
export const ARCHIVE_BUDGET_ENV = "TSRX_OBSERVER_ARCHIVE_DEADLINE_MS";
export const ARCHIVE_STEP_ENV = "TSRX_OBSERVER_ARCHIVE_STEP_DEADLINE_MS";
export const JOB_BUDGET_ENV = "TSRX_OBSERVER_JOB_DEADLINE_MS";
export const ANCHOR_ENV = "TSRX_OBSERVER_ANCHOR_MS";
export const BUDGET_LEDGER_ENV = "TSRX_OBSERVER_BUDGET_LEDGER";
export function fixedJobBudget(anchorMs: number, minutes: 35 | 60) {
  assert(Number.isSafeInteger(anchorMs) && anchorMs > 0);
  assert(minutes === 35 || minutes === 60);
  const result = {
    anchorMs,
    workDeadlineMs: anchorMs + (minutes - 10) * 60_000,
    archiveDeadlineMs: anchorMs + (minutes - 3) * 60_000,
    jobDeadlineMs: anchorMs + minutes * 60_000,
  };
  assert(Object.values(result).every(Number.isSafeInteger));
  return result;
}
export function workDeadlineMs(): number {
  const deadline = Number(process.env[WORK_BUDGET_ENV]);
  assert(
    Number.isSafeInteger(deadline) && deadline > 0,
    "first-step absolute work deadline required",
  );
  return deadline;
}
export function archiveDeadlineMs(): number {
  const deadline = Number(process.env[ARCHIVE_BUDGET_ENV]);
  assert(
    Number.isSafeInteger(deadline) && deadline > workDeadlineMs(),
    "separate fixed archive deadline required",
  );
  const step = process.env[ARCHIVE_STEP_ENV];
  if (step === undefined) return deadline;
  const bounded = Number(step);
  assert(
    Number.isSafeInteger(bounded) && bounded > 0 && bounded <= deadline,
    "archive step can only tighten the first-step deadline",
  );
  return bounded;
}
export function jobDeadlineMs(): number {
  const deadline = Number(process.env[JOB_BUDGET_ENV]);
  assert(
    Number.isSafeInteger(deadline) && deadline > archiveDeadlineMs(),
    "fixed upload reserve required",
  );
  return deadline;
}
export function boundedPhaseMs(
  phase: "work" | "archive",
  maximumMs: number,
  reserveMs = 5000,
  nowMs = Date.now(),
): number {
  assert(Number.isSafeInteger(maximumMs) && maximumMs >= 20);
  assert(Number.isSafeInteger(reserveMs) && reserveMs >= 0);
  assert(Number.isSafeInteger(nowMs) && nowMs > 0);
  const deadline = phase === "work" ? workDeadlineMs() : archiveDeadlineMs();
  if (phase === "archive") jobDeadlineMs();
  const bound = Math.min(maximumMs, deadline - nowMs - reserveMs);
  assert(Number.isSafeInteger(bound) && bound >= 20, `${phase}: absolute deadline exhausted`);
  return bound;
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
    `${phase}: insufficient absolute work budget; preserve partial evidence and archive reserve`,
  );
}
