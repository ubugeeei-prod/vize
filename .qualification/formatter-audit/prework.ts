/** Fixed prework admission caps; the enclosing first-step25minute clock never renews. */
import assert from "node:assert/strict";
export const PREWORK_CAPS_MINUTES = Object.freeze({
  clock: 1,
  "checkout-driver": 2,
  "guard-campaign": 1,
  "checkout-campaign": 2,
  "guard-runtime": 1,
  runtime: 2,
  validate: 1,
  install: 4,
  "strict-controls": 3,
  "kernel-controls": 2,
});
export function requirePreworkBudget(stage: string, startSeconds: number, nowMs: number): void {
  const found = Object.entries(PREWORK_CAPS_MINUTES).find(([name]) => name === stage);
  assert(found, "unknown fixed prework stage");
  assert(Number.isSafeInteger(startSeconds) && startSeconds > 0);
  assert(Number.isSafeInteger(nowMs) && nowMs >= startSeconds * 1000);
  const total = Object.values(PREWORK_CAPS_MINUTES).reduce((n, minutes) => n + minutes, 0);
  assert.equal(total, 19);
  assert(total <= 25);
  assert(
    nowMs + found[1] * 60_000 <= startSeconds * 1000 + 25 * 60_000,
    "fixed prework stage would consume the5minute report reserve",
  );
}
if (import.meta.main) {
  const [stage, ...extra] = process.argv.slice(2);
  assert(stage && extra.length === 0);
  requirePreworkBudget(stage, Number(process.env.AUDIT_JOB_START_SECONDS), Date.now());
}
