import assert from "node:assert/strict";
import { order, type Label } from "./fixture.ts";

const median = (values: number[]) => {
  assert.equal(values.length, 8);
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[3]! + sorted[4]!) / 2;
};

export function role(key: string): "comparison" | "retained-storage" | "diagnostic" {
  if (key.endsWith(":live_after") || key.endsWith(":live_before")) return "retained-storage";
  if (
    ["cold_user_ns", "cold_system_ns", "observer_cpu_ns"].includes(key) ||
    key.startsWith("controller_cpu_") ||
    key.startsWith("phase:timer_control:")
  )
    return "diagnostic";
  return "comparison";
}

// Frozen before the first native observation. A positive delta is never rounded
// into equivalence. This finite diagnostic cannot establish an absolute bound.
export function compare(rows: Array<{ label: Label; metrics: Record<string, number> }>) {
  assert.equal(rows.length, 32);
  assert.deepEqual(
    rows.map((row) => row.label),
    order,
  );
  const keys = Object.keys(rows[0]!.metrics).sort();
  for (const row of rows) {
    assert.deepEqual(Object.keys(row.metrics).sort(), keys);
    for (const value of Object.values(row.metrics))
      assert.ok(Number.isSafeInteger(value) && value >= 0);
  }
  return Object.fromEntries(
    keys.map((key) => {
      const values = rows.map((row) => row.metrics[key]!);
      const ab: number[] = [],
        aa: number[] = [],
        bb: number[] = [];
      for (let offset = 0; offset < 32; offset += 8) {
        const v = values.slice(offset, offset + 8);
        ab.push(v[1]! - v[0]!, v[7]! - v[6]!);
        aa.push(v[3]! - v[0]!, v[5]! - v[6]!);
        bb.push(v[2]! - v[1]!, v[4]! - v[7]!);
      }
      const positive = ab.filter((value) => value > 0).length;
      const unstable = [aa, bb].some(
        (deltas) =>
          Math.abs(median(deltas)) > 0 &&
          Math.max(
            deltas.filter((value) => value > 0).length,
            deltas.filter((value) => value < 0).length,
          ) >= 7,
      );
      const scope = role(key);
      return [
        key,
        {
          role: scope,
          ab_deltas: ab,
          aa_deltas: aa,
          bb_deltas: bb,
          median_ab_delta: median(ab),
          positive_ab_pairs: positive,
          reproducible_regression: scope === "comparison" && median(ab) > 0 && positive >= 7,
          control_instability: scope === "comparison" && unstable,
          diagnostic_instability: scope !== "comparison" && unstable,
          retained_storage_review: scope === "retained-storage" && median(ab) !== 0,
        },
      ];
    }),
  );
}
