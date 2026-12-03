/** Exact real Linux absolute-deadline controls; skipped/partial TAP cannot admit artifacts. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
export const ABSOLUTE_CONTROL_NAMES = [
  "absolute capture refuses an expired first clock before raw descriptors and child admission",
  "absolute capture cannot renew the first clock after a real delayed launch intent",
  "absolute capture rechecks the first clock after an actual raw descriptor delay",
  "absolute capture never renews a deadline crossed inside actual spawn",
  "absolute capture retains clean success and refuses forced or residual owned group completion",
] as const;
export function verifyAbsoluteControls(tap: string): void {
  const lines = tap.split(/\r?\n/u);
  for (const [index, name] of ABSOLUTE_CONTROL_NAMES.entries())
    assert.equal(lines.filter((line) => line === `ok ${index + 1} - ${name}`).length, 1);
  assert(lines.includes("1..5"));
  for (const field of ["tests", "pass"]) assert(lines.includes(`# ${field} 5`));
  for (const field of ["fail", "cancelled", "skipped", "todo"])
    assert(lines.includes(`# ${field} 0`));
}
if (import.meta.main) {
  const [path, ...extra] = process.argv.slice(2);
  assert(path && extra.length === 0);
  verifyAbsoluteControls(readFileSync(path, "utf8"));
}
