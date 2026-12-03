/** Assertion-free JSON boundary. Never accept a compiler/log payload on a TS assertion. */
import { createHash } from "node:crypto";

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export function requireThat(value: boolean, message: string): asserts value {
  if (!value) throw new Error(message);
}
export function record(value: unknown, where = "value"): Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`${where}: object required`);
  return value;
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
export function array(value: unknown, where = "value"): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${where}: array required`);
  return value;
}
export function string(value: unknown, where = "value", empty = false): string {
  if (typeof value !== "string" || (!empty && value.length === 0))
    throw new Error(`${where}: string required`);
  return value;
}
export function integer(value: unknown, where = "value", minimum = 0): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum)
    throw new Error(`${where}: safe integer >=${minimum} required`);
  return value;
}
export function signedInteger(value: unknown, where = "value"): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value))
    throw new Error(`${where}: signed safe integer required`);
  return value;
}
export function boolean(value: unknown, where = "value"): boolean {
  if (typeof value !== "boolean") throw new Error(`${where}: boolean required`);
  return value;
}
export function hash(value: unknown, where = "SHA256"): string {
  const result = string(value, where);
  requireThat(/^[a-f0-9]{64}$/u.test(result), `${where}: lowercase SHA256 required`);
  return result;
}
export function revision(value: unknown, where = "revision"): string {
  const result = string(value, where);
  requireThat(/^[a-f0-9]{40}$/u.test(result), `${where}: full Git revision required`);
  return result;
}
export function fields(
  value: Record<string, unknown>,
  keys: readonly string[],
  where: string,
): void {
  requireThat(
    JSON.stringify(Object.keys(value).sort()) === JSON.stringify([...keys].sort()),
    `${where}: missing/unknown fields`,
  );
}
export function parse(text: string, where = "JSON"): unknown {
  try {
    const value: unknown = JSON.parse(text);
    return value;
  } catch (cause: unknown) {
    throw new Error(`${where}: malformed JSON`, { cause });
  }
}
export function json(value: unknown, where = "JSON"): Json {
  if (typeof value === "string") {
    requireThat(value.isWellFormed(), `${where}: lone surrogate cannot occur in Rust UTF8 JSON`);
    return value;
  }
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") {
    requireThat(
      Number.isSafeInteger(value),
      `${where}: JSON numbers must be lossless safe integers`,
    );
    return value;
  }
  if (Array.isArray(value))
    return array(value).map((item, index) => json(item, `${where}[${index}]`));
  const object = record(value, where),
    result: { [key: string]: Json } = {};
  for (const key of Object.keys(object)) {
    requireThat(key.isWellFormed(), `${where}: lone surrogate key cannot occur in Rust UTF8 JSON`);
    // Avoid assignment semantics on __proto__; authored JSON keys still survive losslessly.
    Object.defineProperty(result, key, {
      value: json(object[key], `${where}.${key}`),
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return result;
}
export function canonical(value: unknown): string {
  const item = json(value);
  if (item === null || typeof item !== "object") return JSON.stringify(item);
  if (Array.isArray(item)) return `[${item.map(canonical).join(",")}]`;
  return `{${Object.keys(item)
    .sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
    .map((key) => `${JSON.stringify(key)}:${canonical(item[key])}`)
    .join(",")}}`;
}
export function equal(actual: unknown, expected: unknown, where: string): void {
  requireThat(canonical(actual) === canonical(expected), `${where}: differs`);
}
export function sha256(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}
export function strings(value: unknown, where: string): string[] {
  return array(value, where).map((item, index) => string(item, `${where}[${index}]`));
}
export function get<T>(items: readonly T[], index: number, where: string): T {
  const value = items[index];
  requireThat(value !== undefined, `${where}: missing index ${index}`);
  return value;
}
export function unique(items: readonly string[], where: string): void {
  requireThat(new Set(items).size === items.length, `${where}: duplicate identity`);
}
export function relativePath(value: unknown, where: string): string {
  const result = string(value, where);
  requireThat(
    !result.startsWith("/") &&
      !result.includes("\\") &&
      result.split("/").every((part) => part !== "" && part !== "." && part !== ".."),
    `${where}: safe relative path required`,
  );
  return result;
}
