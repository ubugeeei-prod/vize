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
// Criterion's unchanged default constructor probes gnuplot before any window.
// The child inherits Callgrind but collects no instructions. Account for that
// one process explicitly; an arbitrary extra zero dump must still refuse.
export function instructionDumpInventory(
  dumps: readonly { name: string; text: string }[],
  prefix: string,
  stderr: string,
): void {
  const command = [...stderr.matchAll(/^==([1-9]\d*)== Command: \.\/observer$/gm)];
  assert.equal(command.length, 1, "one actual Callgrind owner command");
  const owner = string(command[0]?.[1], "owner PID");
  const header = (text: string, key: string): string => {
    const lines = text.split("\n").filter((line) => line.startsWith(key + ":"));
    assert.equal(lines.length, 1, `one ${key} header`);
    return string(lines[0]?.slice(key.length + 1).trim(), key);
  };
  assert.equal(dumps.length, 8, "six windows and exactly two zero termination processes");
  const files = new Map(dumps.map((dump) => [dump.name, dump.text]));
  assert.equal(files.size, 8, "no duplicate raw dump files");
  const owned = (name: string, pid: string, part: number): string => {
    const text = string(files.get(name), "required raw dump");
    assert.equal(header(text, "pid"), pid, "filename and actual PID agree");
    assert.equal(header(text, "part"), String(part), "actual process part order");
    assert.equal(header(text, "cmd"), "./observer", "same actual normal bench command");
    files.delete(name);
    return text;
  };
  for (const [index, id] of ids.entries()) {
    const text = owned(`${prefix}.${owner}.${index + 1}`, owner, index + 1);
    assert.equal(header(text, "desc: Trigger"), `Client Request: ${id}`);
  }
  const ownerEnd = owned(`${prefix}.${owner}`, owner, 7);
  assert.equal(header(ownerEnd, "desc: Trigger"), "Program termination");
  assert.equal(header(ownerEnd, "totals"), "0", "no owner work outside windows");
  assert.equal(files.size, 1, "exactly one pre-window probe process remains");
  const remaining = [...files.entries()][0];
  if (remaining === undefined) throw new Error("missing probe process");
  const [name, text] = remaining;
  const probe = header(text, "pid");
  assert.match(probe, /^[1-9]\d*$/u);
  assert.notEqual(probe, owner, "probe is a distinct process; no adjacent-PID assumption");
  const probeEnd = owned(`${prefix}.${probe}`, probe, 1);
  assert.equal(name, `${prefix}.${probe}`, "no unaccounted dump name");
  assert.equal(header(probeEnd, "desc: Trigger"), "Program termination");
  assert.equal(header(probeEnd, "desc: Timerange"), "Basic block 0 - 0");
  assert.equal(header(probeEnd, "totals"), "0", "probe collected no instructions");
  const zero = [...stderr.matchAll(new RegExp(`^==${probe}== Collected\\s*:(.*)$`, "gm"))];
  const refs = [...stderr.matchAll(new RegExp(`^==${probe}== I\\s+refs:(.*)$`, "gm"))];
  const backend = stderr.indexOf("Gnuplot not found or not usable, using plotters backend\n");
  const firstWindow = stderr.indexOf("VIZE_INSTRUCTION_BENCH ");
  assert.equal(zero.length, 1, "one actual zero probe collection receipt");
  assert.equal(refs.length, 1, "one actual zero probe instruction receipt");
  assert.equal(zero[0]?.[1]?.trim(), "0", "actual probe collection count is exactly zero");
  assert.equal(refs[0]?.[1]?.trim(), "0", "actual probe instruction count is exactly zero");
  assert.ok(zero[0]?.index !== undefined && refs[0]?.index !== undefined);
  assert.ok(zero[0].index < refs[0].index && refs[0].index < backend);
  assert.ok(backend < firstWindow && firstWindow >= 0, "probe completed before every window");
  assert.equal(files.size, 0, "every raw dump accounted for");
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
