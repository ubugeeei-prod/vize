import assert from "node:assert/strict";
import { test } from "node:test";
import { latencyOrders, latencySummary } from "./script-binding-latency-study.ts";

void test("twelve frozen blocks balance every arm in each execution position", () => {
  for (const arm of ["base", "head", "controlA", "controlB"]) {
    const positions = [0, 0, 0, 0];
    for (let block = 0; block < 12; block++) {
      const order = latencyOrders[block % latencyOrders.length];
      assert.equal(new Set(order).size, 4);
      positions[order.indexOf(arm as "base")]++;
    }
    assert.deepEqual(positions, [3, 3, 3, 3]);
  }
});

void test("paired summaries preserve adverse samples and distinguish a same-binary control", () => {
  const values = Array.from({ length: 12 }, (_, i) => 100 + i * 20);
  const head = values.map((v) => v * 1.1);
  head[11] = values[11] * 4;
  const result = latencySummary({ base: values, head, controlA: values, controlB: values });
  assert.equal(result.medianPairedRatio, 1.1);
  assert.equal(result.medianControlPairedRatio, 1);
  assert.equal(result.pairedRatios.length, 12);
  assert.equal(result.pairedRatios[11], 4);
  assert.throws(() =>
    latencySummary({ base: values, head: head.slice(1), controlA: values, controlB: values }),
  );
  assert.throws(() =>
    latencySummary({
      base: values,
      head: [...head.slice(0, 11), Number.NaN],
      controlA: values,
      controlB: values,
    }),
  );
});
