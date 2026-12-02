import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
export function invariant(value: unknown, label: string): asserts value {
  if (!value) throw new Error(label);
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
export function record(value: unknown, label: string): Record<string, unknown> {
  invariant(isRecord(value), label);
  return value;
}
export function array(value: unknown, label: string): unknown[] {
  invariant(Array.isArray(value), label);
  return value;
}
export function text(value: unknown, label: string): string {
  invariant(typeof value === "string", label);
  return value;
}
export function natural(value: unknown, label: string): number {
  invariant(typeof value === "number" && Number.isSafeInteger(value) && value >= 0, label);
  return value;
}
export function equal(actual: unknown, expected: unknown, label: string): void {
  invariant(JSON.stringify(actual) === JSON.stringify(expected), label);
}
export function utf8(bytes: Uint8Array): string {
  invariant(!(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf), "Unexpected BOM");
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
}
export function parse(bytes: Uint8Array): unknown {
  return JSON.parse(utf8(bytes));
}
export function readJson(path: string): unknown {
  return parse(readFileSync(path));
}
export function sha(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}
export function writeJson(path: string, value: unknown): void {
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
}
