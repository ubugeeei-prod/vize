import assert from "node:assert/strict";
import { Random } from "./rng.ts";
import { median } from "./types.ts";
export type Label = "A1" | "A2" | "B";
export type Timed = { nanos: number };
export type Triplet<T extends Timed> = { index: number; order: Label[] } & Record<Label, T>;
const rng = new Random(20261203);
function bootstrap(values: number[]): [number, number] {
  const randomizer = new Random(8416874);
  const samples = Array.from({ length: 10000 }, () =>
    median(
      Array.from(
        { length: values.length },
        () => values[Math.floor(randomizer.random() * values.length)]!,
      ),
    ),
  ).sort((a, b) => a - b);
  return [samples[249]!, samples[9749]!];
}

export function summary<T extends Timed>(rows: Triplet<T>[]) {
  const ratios = rows.map((row) => row.B.nanos / ((row.A1.nanos + row.A2.nanos) / 2));
  const controls = rows.map((row) => row.A2.nanos / row.A1.nanos);
  return {
    pairs: rows.length,
    candidateToControlMeanMedian: median(ratios),
    candidateRatioMedian95PercentBootstrapCI: bootstrap(ratios),
    sameBinaryRatioMedian: median(controls),
    sameBinaryRatioMedian95PercentBootstrapCI: bootstrap(controls),
    baseMedianNanos: median(rows.flatMap((row) => [row.A1.nanos, row.A2.nanos])),
    headMedianNanos: median(rows.map((row) => row.B.nanos)),
    ratios,
    sameBinaryRatios: controls,
  };
}

export function orders(): Label[][] {
  const cycles: Label[][] = [
    ["A1", "A2", "B"],
    ["A1", "B", "A2"],
    ["A2", "A1", "B"],
    ["A2", "B", "A1"],
    ["B", "A1", "A2"],
    ["B", "A2", "A1"],
  ];
  const values = Array.from({ length: 3 }, () => {
    const block = cycles.map((order) => [...order]);
    rng.shuffle(block);
    return block;
  }).flat();
  assert.equal(values.length, 18);
  return values;
}
