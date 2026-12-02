import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeBlocks, type Trial } from "./analysis.ts";

function trials(candidate: number): Trial[] {
  return Array.from({ length: 6 }, (_, index) => [
    { block: index + 1, condition: "A1" as const, milliseconds: 45_000, peakRssKiB: 4_000_000 },
    { block: index + 1, condition: "A2" as const, milliseconds: 45_000, peakRssKiB: 4_000_000 },
    { block: index + 1, condition: "B" as const, milliseconds: candidate, peakRssKiB: 4_000_000 },
  ]).flat();
}

test("identical controls keep zero empirical effects and all 6^6 block resamples", () => {
  const result = analyzeBlocks(trials(45_000));
  assert.equal(result.latency.effectPercent, 0);
  assert.equal(result.latency.interval.upperPercent, 0);
  assert.equal(result.rss.effectPercent, 0);
  assert.equal(result.latency.interval.resamples, 46_656);
  assert.equal(result.performanceHold, false);
});

test("a positive latency or RSS effect keeps the performance hold", () => {
  const slower = analyzeBlocks(trials(46_000));
  assert.equal(slower.performanceHold, true);
  assert.ok(slower.latency.interval.upperPercent > 0);
  const larger = trials(44_000);
  for (const row of larger) if (row.condition === "B") row.peakRssKiB += 40_000;
  assert.equal(analyzeBlocks(larger).performanceHold, true);
});

test("missing, repeated, invalid or excluded block observations are refused", () => {
  assert.throws(() => analyzeBlocks(trials(45_000).slice(1)));
  const repeated = trials(45_000);
  repeated[0]!.condition = "A2";
  assert.throws(() => analyzeBlocks(repeated));
  const invalid = trials(45_000);
  invalid[3]!.milliseconds = Number.NaN;
  assert.throws(() => analyzeBlocks(invalid));
});
