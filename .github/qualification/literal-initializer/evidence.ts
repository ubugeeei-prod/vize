import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { ids } from "./protocol.ts";
export const sha = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");
export const decode = (bytes: Buffer): string => new TextDecoder("utf-8", { fatal: true }).decode(bytes);
export const json = (bytes: Buffer): unknown => JSON.parse(decode(bytes));
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
export function record(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`${label}: object required`);
  return value;
}
export function string(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0) throw new Error(`${label}: nonempty string required`);
  return value;
}
export function integer(value: unknown, label: string, positive = false): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < (positive ? 1 : 0)) throw new Error(`${label}: safe integer required`);
  return value;
}
export function array(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${label}: array required`);
  return value;
}
export function fields(value: Record<string, unknown>, keys: readonly string[], label: string): void {
  assert.deepEqual(Object.keys(value).sort(), [...keys].sort(), `${label}: exact fields`);
}
export type Packet = { id: string; source: string; packet: string; allocationCalls: number | null; peakBytes: number | null; retainedBytes: number | null };
export function packets(raw: Buffer, mode: "allocations" | "instructions"): Packet[] {
  const text = decode(raw);
  assert.ok(text.endsWith("\n"), "one closed newline per packet");
  const lines = text.slice(0, -1).split("\n");
  assert.equal(lines.length, 20, "all20 complete source/result packets required");
  return lines.map((line, index) => {
    assert.ok(line.startsWith("{") && line.endsWith("}"), "closed original JSON line");
    const parsed: unknown = JSON.parse(line);
    const row = record(parsed, "packet");
    fields(row, mode === "allocations" ? ["id", "source", "packet", "allocationCalls", "peakBytes", "retainedBytes"] : ["id", "source", "packet"], "packet");
    assert.equal(row.id, ids[index], "exact complete original case order");
    const id = string(row.id, "id"), packet = string(row.packet, "packet");
    if (typeof row.source !== "string") throw new Error("original source string required");
    assert.match(packet, id.startsWith("direct-") ? /^Direct \{ rows: \[/u : /^Editor\(Ok\(LiteralEditorProducts \{/u);
    const allocationCalls = mode === "allocations" ? integer(row.allocationCalls, "allocationCalls", id !== "direct-supported-0") : null;
    const peakBytes = mode === "allocations" ? integer(row.peakBytes, "peakBytes", id !== "direct-supported-0") : null;
    const retainedBytes = mode === "allocations" ? integer(row.retainedBytes, "retainedBytes", id !== "direct-supported-0") : null;
    if (mode === "allocations" && id === "direct-supported-0") assert.deepEqual([allocationCalls, peakBytes, retainedBytes], [0, 0, 0]);
    return { id, source: row.source, packet, allocationCalls, peakBytes, retainedBytes };
  });
}
export function samePackets(left: readonly Packet[], right: readonly Packet[]): void {
  assert.equal(left.length, 20); assert.equal(right.length, 20);
  for (let index = 0; index < 20; index++) {
    const a = left[index], b = right[index];
    if (a === undefined || b === undefined) throw new Error("missing complete packet");
    assert.deepEqual([a.id, a.source, a.packet], [b.id, b.source, b.packet], "whole ordered source+public result equality");
  }
}
export function noAllocationRegression(base: readonly Packet[], head: readonly Packet[]): void {
  samePackets(base, head);
  for (let index = 0; index < 20; index++) {
    const a = base[index], b = head[index];
    if (a === undefined || b === undefined) throw new Error("missing allocation packet");
    for (const key of ["allocationCalls", "peakBytes", "retainedBytes"] as const) {
      assert.notEqual(a[key], null); assert.notEqual(b[key], null);
      if (a[key] === null || b[key] === null || b[key] > a[key]) throw new Error(`${a.id}: ${key} regression ${a[key]}/${b[key]}`);
    }
  }
}
export function noInstructionRegression(base: readonly (readonly number[])[], head: readonly (readonly number[])[]): void {
  assert.equal(base.length, 3, "all three original baseline repeats required");
  assert.equal(head.length, 3, "all three original candidate repeats required");
  for (const repeat of [...base, ...head]) {
    assert.equal(repeat.length, 20, "all twenty original instruction windows required");
    for (let index = 0; index < 20; index++) integer(repeat[index], "actual positive Ir", true);
  }
  for (let index = 0; index < 20; index++) for (const baseline of base) for (const candidate of head) {
    const a = baseline[index], b = candidate[index];
    if (a === undefined || b === undefined || b > a) throw new Error(`${ids[index]}: cross-repeat actual Ir regression ${a}/${b}`);
  }
}
export function callable(module: unknown, name: string): (argument: string) => unknown {
  const fn = record(module, "actual owning parser exports")[name];
  if (typeof fn !== "function") throw new Error(`missing actual parser ${name}`);
  return argument => { const result: unknown = Reflect.apply(fn, undefined, [argument]); return result; };
}
export function identities(value: unknown): ReadonlyMap<unknown, unknown> {
  if (!(value instanceof Map)) throw new Error("actual identity map required");
  return value;
}
