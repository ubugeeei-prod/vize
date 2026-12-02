/** Runtime guards for complete qualification data; no parsed-data assertions. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
export type JsonValue = null | boolean | number | string | JsonValue[] | JsonObject;
export type JsonObject = { [key: string]: JsonValue };
/** Call only after raw bytes are retained; never replace malformed sequences. */
export function fatalUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
}
export function object(
  value: unknown,
  description = "object required",
): asserts value is Record<string, unknown> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value), description);
}
export function exactKeys(
  value: Record<string, unknown>,
  keys: string[],
  description: string,
): void {
  assert.deepEqual(Object.keys(value).sort(), [...keys].sort(), description);
}
export function natural(value: unknown, description: string): asserts value is number {
  assert(typeof value === "number" && Number.isSafeInteger(value) && value >= 0, description);
}
export function strings(value: unknown, description: string): asserts value is string[] {
  assert(
    Array.isArray(value) && value.every((entry: unknown) => typeof entry === "string"),
    description,
  );
}
export function jsonValue(value: unknown): value is JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every((entry: unknown) => jsonValue(entry));
  return typeof value === "object" && Object.values(value).every(jsonValue);
}
export function jsonHash(value: unknown): string {
  assert(jsonValue(value), "finite JSON required");
  const sorted = (entry: JsonValue): JsonValue => {
    if (Array.isArray(entry)) return entry.map(sorted);
    if (entry !== null && typeof entry === "object")
      return Object.fromEntries(
        Object.keys(entry)
          .sort()
          .map((key) => [key, sorted(entry[key]!)]),
      );
    return entry;
  };
  return createHash("sha256")
    .update(JSON.stringify(sorted(value)))
    .digest("hex");
}
