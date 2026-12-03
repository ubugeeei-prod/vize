import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { ids, fixturePaths } from "./protocol.ts";
export const sha = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");
export const decode = (bytes: Buffer): string =>
  new TextDecoder("utf-8", { fatal: true }).decode(bytes);
export const json = (bytes: Buffer): unknown => JSON.parse(decode(bytes));
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
export function record(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`${label}: object required`);
  return value;
}
export function string(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0)
    throw new Error(`${label}: nonempty string required`);
  return value;
}
export function integer(value: unknown, label: string, positive = false): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < (positive ? 1 : 0))
    throw new Error(`${label}: safe integer required`);
  return value;
}
export function array(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${label}: array required`);
  return value;
}
export function fields(
  value: Record<string, unknown>,
  keys: readonly string[],
  label: string,
): void {
  assert.deepEqual(Object.keys(value).sort(), [...keys].sort(), `${label}: exact fields`);
}
export type Packet = {
  id: string;
  source: string;
  packet: string;
  changed: boolean | null;
  allocationCalls: number | null;
  peakBytes: number | null;
  retainedBytes: number | null;
};
export function packets(raw: Buffer, mode: "allocations" | "instructions"): Packet[] {
  const text = decode(raw);
  assert.ok(text.endsWith("\n"), "one closed newline per packet");
  const lines = text.slice(0, -1).split("\n");
  assert.equal(lines.length, 6, "all6 complete source/result packets required");
  return lines.map((line, index) => {
    assert.ok(line.startsWith("{") && line.endsWith("}"), "closed original JSON line");
    const parsed: unknown = JSON.parse(line);
    const row = record(parsed, "output");
    fields(
      row,
      mode === "allocations"
        ? ["id", "source", "output", "changed", "allocationCalls", "peakBytes", "retainedBytes"]
        : ["id", "source", "output", "changed"],
      "output",
    );
    assert.equal(row.id, ids[index], "exact complete original case order");
    const id = string(row.id, "id"),
      packet = string(row.output, "output");
    const changed = row.changed;
    if (id.startsWith("formatter_sfc_")) {
      if (typeof changed !== "boolean") throw new Error("actual SFC changed flag required");
    } else if (changed !== null) throw new Error("string-only return has no changed flag");
    if (typeof row.source !== "string") throw new Error("original source string required");
    const relative =
      index < 4
        ? "../../../" + fixturePaths[index]
        : "./fixtures/" + (index === 4 ? "unquoted-eight.txt" : "quoted-eight.txt");
    assert.equal(
      row.source,
      readFileSync(new URL(relative, import.meta.url), "utf8"),
      "exact original frozen input bytes",
    );
    if (index >= 4)
      assert.equal(
        packet,
        readFileSync(
          new URL(
            "./fixtures/" +
              (index === 4 ? "unquoted-eight.expected.txt" : "quoted-eight.expected.txt"),
            import.meta.url,
          ),
          "utf8",
        ),
        "each independent complete expected output",
      );

    const allocationCalls =
      mode === "allocations" ? integer(row.allocationCalls, "allocationCalls", true) : null;
    const peakBytes = mode === "allocations" ? integer(row.peakBytes, "peakBytes", true) : null;
    const retainedBytes =
      mode === "allocations" ? integer(row.retainedBytes, "retainedBytes", true) : null;

    return { id, source: row.source, packet, changed, allocationCalls, peakBytes, retainedBytes };
  });
}
export function samePackets(left: readonly Packet[], right: readonly Packet[]): void {
  assert.equal(left.length, 6);
  assert.equal(right.length, 6);
  for (let index = 0; index < 6; index++) {
    const a = left[index],
      b = right[index];
    if (a === undefined || b === undefined) throw new Error("missing complete packet");
    assert.deepEqual(
      [a.id, a.source, a.packet, a.changed],
      [b.id, b.source, b.packet, b.changed],
      "whole ordered source+public result equality",
    );
  }
}
export function noAllocationRegression(base: readonly Packet[], head: readonly Packet[]): void {
  samePackets(base, head);
  for (let index = 0; index < 6; index++) {
    const a = base[index],
      b = head[index];
    if (a === undefined || b === undefined) throw new Error("missing allocation packet");
    for (const key of ["allocationCalls", "peakBytes", "retainedBytes"] as const) {
      assert.notEqual(a[key], null);
      assert.notEqual(b[key], null);
      if (a[key] === null || b[key] === null || b[key] > a[key])
        throw new Error(`${a.id}: ${key} regression ${a[key]}/${b[key]}`);
    }
  }
}
export function callable(module: unknown, name: string): (argument: string) => unknown {
  const fn = record(module, "actual owning parser exports")[name];
  if (typeof fn !== "function") throw new Error(`missing actual parser ${name}`);
  return (argument) => {
    const result: unknown = Reflect.apply(fn, undefined, [argument]);
    return result;
  };
}
export function identities(value: unknown): ReadonlyMap<unknown, unknown> {
  if (!(value instanceof Map)) throw new Error("actual identity map required");
  return value;
}
