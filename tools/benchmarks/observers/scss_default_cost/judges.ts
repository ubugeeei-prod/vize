import assert from "node:assert/strict";
import { ids, inputs, percentile, type Row } from "./cost-protocol.ts";

export type Side = {
  image: { sha256: string; bytes: number };
  packet: Row[];
  ir: Row[][];
  alloc: Row[][];
  normal: Row[];
  oldOwner: { input: string; separate: number[]; joined: number[] }[];
};

// This runs AFTER the entire fixed population is durable, including timings
// that fail a judge. No aggregation can hide a single moved row or percentile.
export function judge(sides: Record<string, Side>): string[] {
  assert.deepEqual(Object.keys(sides), ["b", "h", "b-twin", "h-twin"]);
  const holds: string[] = [];
  const exact = (a: unknown, b: unknown, why: string) => {
    try {
      assert.deepEqual(a, b);
    } catch {
      holds.push(why);
    }
  };
  for (const [role, side] of Object.entries(sides)) {
    assert.equal(side.ir.length, 3);
    assert.equal(side.alloc.length, 3);
    for (const kind of ["ir", "alloc"] as const)
      for (const [i, sample] of side[kind].entries()) {
        assert.deepEqual(
          sample.map((row) => row.id),
          ids,
        );
        exact(sample, side[kind][0], `${role} ${kind} repeat ${i + 1} differs`);
      }
    for (const input of inputs) {
      const a = side.normal.find((row) => row.id === `scss-default-separate-${input}`)!;
      const b = side.normal.find((row) => row.id === `scss-default-joined-${input}`)!;
      if (percentile(b, 15) > percentile(a, 15))
        holds.push(`${role} old owner joined p50 ${input}`);
      const allocA = side.alloc[0]!.find((row) => row.id === a.id)!;
      const allocB = side.alloc[0]!.find((row) => row.id === b.id)!;
      for (const key of ["calls", "peak"])
        if ((allocB[key] as number) > (allocA[key] as number))
          holds.push(`${role} old owner joined ${key} ${input}`);
    }
    assert.deepEqual(
      side.oldOwner.map((row) => row.input),
      ["nested", "module", "many rules"],
    );
    for (const row of side.oldOwner) {
      assert.equal(row.separate.length, 3);
      assert.equal(row.joined.length, 3);
      if (row.joined.some((value, i) => value > row.separate[i]!))
        holds.push(`${role} original unchanged profile ${row.input}`);
    }
  }
  for (const [primary, twin] of [
    ["b", "b-twin"],
    ["h", "h-twin"],
  ]) {
    const a = sides[primary!]!,
      b = sides[twin!]!;
    for (const key of ["image", "packet", "ir", "alloc"] as const)
      exact(a[key], b[key], `${primary} ${key} twin mismatch`);
  }
  for (const [base, head] of [
    ["b", "h"],
    ["b-twin", "h-twin"],
  ]) {
    const a = sides[base!]!,
      b = sides[head!]!;
    exact(a.packet, b.packet, `${base}/${head} full old API packet mismatch`);
    for (const id of ids) {
      for (const [kind, keys] of [
        ["ir", ["instructions"]],
        ["alloc", ["calls", "peak"]],
      ] as const) {
        const before = a[kind][0]!.find((row) => row.id === id)!;
        const after = b[kind][0]!.find((row) => row.id === id)!;
        for (const key of keys)
          if ((after[key] as number) > (before[key] as number))
            holds.push(`${base}/${head} ${id} ${key} increased`);
      }
      for (const [index, label] of [
        [15, "p50"],
        [29, "p95"],
      ] as const) {
        const before = percentile(
          a.normal.find((row) => row.id === id)!,
          index,
        );
        const after = percentile(
          b.normal.find((row) => row.id === id)!,
          index,
        );
        if (after > before)
          holds.push(`${base}/${head} ${id} ${label} increased ${before}→${after}`);
      }
    }
  }
  return holds;
}
