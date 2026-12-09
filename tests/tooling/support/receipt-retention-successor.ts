import assert from "node:assert/strict";

/**
 * v1 binding receipts cite test-case reports and Content Mapper owner packets,
 * so those uploads moved from 7 to 90 days. Frozen whole-job digests predate
 * that, so these helpers restore only that one value before hashing.
 */
const RECEIPT_ARTIFACT = /^(?:test-cases-|content-mapper-owner-)/u;
const BEFORE = 7;
const AFTER = 90;

type Step = Record<string, unknown> & { with?: Record<string, unknown> };

/** A job or composite action with every receipt upload kept for 7 days again. */
export function receiptRetentionBefore<T>(producer: T): T {
  const original = structuredClone(producer);
  const steps = (original as { steps?: unknown }).steps;
  if (!Array.isArray(steps)) return original;
  for (const step of steps as Step[]) {
    const name = step.with?.name;
    if (typeof name !== "string" || !RECEIPT_ARTIFACT.test(name)) continue;
    assert.equal(step.with!["retention-days"], AFTER, `${name} keeps receipts for 90 days`);
    step.with!["retention-days"] = BEFORE;
  }
  return original;
}

/** Workflow text with every receipt upload kept for 7 days again. */
export function withoutReceiptRetention(source: string): string {
  const lines = source.split("\n");
  for (let index = 0; index < lines.length; index++) {
    const name = /^(\s+)name: (\S+)/u.exec(lines[index]!);
    if (!name || !RECEIPT_ARTIFACT.test(name[2]!)) continue;
    for (let next = index + 1; next < lines.length; next++) {
      const line = lines[next]!;
      if (!line.startsWith(name[1]!) || line.startsWith(`${name[1]}- `)) break;
      if (line === `${name[1]}retention-days: ${AFTER}`) {
        lines[next] = `${name[1]}retention-days: ${BEFORE}`;
        break;
      }
    }
  }
  return lines.join("\n");
}
