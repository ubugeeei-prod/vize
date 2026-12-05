import assert from "node:assert/strict";
import { test } from "node:test";
import { latencyOrders } from "./script-binding-latency-study.ts";
import { nativeLatencyPlan, nativeLatencySummary } from "./script-binding-native-latency-study.ts";

void test("native plan binds exact sources and fixed count before any observation", () => {
  const source = { base: "a".repeat(40), head: "b".repeat(40) };
  const plan = {
    schema: "vize.native-latency-plan",
    version: 1,
    source,
    lane: "check-max",
    blocks: 32,
    corpusSfcFiles: 1000,
  };
  assert.deepEqual(nativeLatencyPlan(plan, source), plan);
  assert.throws(() => nativeLatencyPlan({ ...plan, blocks: 12 }, source));
  assert.throws(() => nativeLatencyPlan({ ...plan, lane: "check" }, source));
  assert.throws(() => nativeLatencyPlan({ ...plan, threshold: 1.05 }, source));
  assert.throws(() => nativeLatencyPlan(plan, { ...source, head: "c".repeat(40) }));
  assert.throws(() =>
    nativeLatencyPlan(
      { ...plan, source: { base: source.base, head: source.base } },
      { base: source.base, head: source.base },
    ),
  );
});

void test("32 blocks give each arm eight observations in every position", () => {
  for (const arm of ["base", "head", "controlA", "controlB"] as const) {
    const positions = [0, 0, 0, 0];
    for (let block = 0; block < 32; block++) positions[latencyOrders[block % 4].indexOf(arm)]++;
    assert.deepEqual(positions, [8, 8, 8, 8]);
  }
});

void test("native summary keeps every adverse pair and rejects incomplete samples", () => {
  const base = Array.from({ length: 32 }, (_, i) => 100 + i);
  const head = base.map((n) => n * 1.125);
  head[31] = base[31] * 4;
  const result = nativeLatencySummary({ base, head, controlA: base, controlB: base });
  assert.equal(result.medianPairedRatio, 1.125);
  assert.equal(result.medianControlPairedRatio, 1);
  assert.equal(result.pairedRatios.length, 32);
  assert.equal(result.pairedRatios[31], 4);
  assert.throws(() =>
    nativeLatencySummary({ base, head: head.slice(1), controlA: base, controlB: base }),
  );
  assert.throws(() =>
    nativeLatencySummary({
      base,
      head: [...head.slice(0, 31), NaN],
      controlA: base,
      controlB: base,
    }),
  );
});
