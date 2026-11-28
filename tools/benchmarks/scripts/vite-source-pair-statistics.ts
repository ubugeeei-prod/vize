import assert from "node:assert/strict";
import { number, type Row } from "./vite-source-pair-data.ts";
export const orders = [
  ["base", "head", "head-control", "base-control"],
  ["head", "base-control", "base", "head-control"],
  ["base-control", "head-control", "head", "base"],
  ["head-control", "base", "base-control", "head"],
];
export const phases = [
  "firstLoad",
  "oneComponent",
  "oneComponentRestore",
  "sharedType",
  "sharedTypeRestore",
] as const;
export function median(values: number[]): number {
  assert.ok(values.length > 0);
  const sorted = [...values].sort((a, b) => a - b),
    middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
export function medians(rows: Row[], metric: string): Record<string, number> {
  return Object.fromEntries(
    orders[0].map((label) => [
      label,
      median(
        rows
          .filter((row) => row.label === label && row.cohort === "measured")
          .map((row) => number(row[metric])),
      ),
    ]),
  );
}
export function increases(rows: Row[]): Record<string, boolean> {
  return Object.fromEntries(
    ["cpuSeconds", "rssBytes", "wallMs"].map((metric) => {
      const m = medians(rows, metric);
      return [metric, Math.min(m.head, m["head-control"]) > Math.max(m.base, m["base-control"])];
    }),
  );
}
export function schedule(): { cohort: string; round: number; order: string[] }[] {
  return [
    { cohort: "warmup", round: 0, order: orders[0] },
    ...orders.map((order, round) => ({ cohort: "measured", round, order })),
  ];
}
