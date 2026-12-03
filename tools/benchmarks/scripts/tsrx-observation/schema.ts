/** Finite controller schema checks; these supply no product-source authority. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
export function object(value: unknown, label: string): asserts value is Record<string, unknown> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value), label);
}
export function strings(value: unknown, label: string): asserts value is string[] {
  assert(Array.isArray(value) && value.every((entry) => typeof entry === "string"), label);
}
export function sha(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}
