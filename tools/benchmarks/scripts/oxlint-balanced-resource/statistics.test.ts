import assert from "node:assert/strict";
import { test } from "node:test";
import { schedule } from "./design.ts";
import {
  analyze,
  studentTCdf,
  studentTQuantile,
  summarize,
  validateObservations,
} from "./statistics.ts";
import type { Metric, Observation } from "./statistics.ts";
import type { Condition } from "./design.ts";

function cohort(effect: (cycle: number, condition: Condition) => number): Observation[] {
  return schedule().flatMap((block) =>
    block.conditions.flatMap((condition, pairPosition) =>
      ([0, 1] as const).map((processPosition) => {
        const variant = block.variants[pairPosition * 2 + processPosition];
        assert.ok(variant);
        const factor = variant === "B" ? Math.exp(effect(block.cycle, condition)) : 1;
        return {
          cycle: block.cycle,
          row: block.row,
          pairPosition,
          processPosition,
          condition,
          variant,
          cpuSeconds: 2 * factor,
          wallSeconds: 2.2 * factor,
          maxRssBytes: Math.round(128 * 1024 * 1024 * factor),
        };
      }),
    ),
  );
}

const variations = [-0.01, -0.011, -0.009, -0.0105, -0.01, -0.011, -0.009, -0.0105];
function variation(cycle: number): number {
  const value = variations[cycle];
  assert.notEqual(value, undefined);
  return value as number;
}

test("Student-t implementation agrees with independent exact df1 Cauchy and df2 identities", () => {
  for (const probability of [0.005, 0.025, 0.1, 0.5, 0.95, 1 - 0.05 / 6, 0.995]) {
    const df1 = Math.tan(Math.PI * (probability - 0.5));
    const unit = 2 * probability - 1;
    const df2 = (Math.SQRT2 * unit) / Math.sqrt(1 - unit ** 2);
    assert.ok(
      Math.abs(studentTQuantile(probability, 1) - df1) < 1e-10 * Math.max(1, Math.abs(df1)),
    );
    assert.ok(
      Math.abs(studentTQuantile(probability, 2) - df2) < 1e-10 * Math.max(1, Math.abs(df2)),
    );
  }
  for (const df of [1, 2, 3, 7, 31]) {
    assert.equal(studentTCdf(0, df), 0.5);
    for (const probability of [0.005, 0.025, 0.25, 0.75, 0.95, 1 - 0.05 / 6, 0.995]) {
      const quantile = studentTQuantile(probability, df);
      assert.ok(Math.abs(studentTCdf(quantile, df) - probability) < 1e-12);
      assert.ok(Math.abs(studentTQuantile(1 - probability, df) + quantile) < 1e-9);
    }
  }
  for (const invalid of [0, 1, NaN, Infinity]) assert.throws(() => studentTQuantile(invalid, 7));
  assert.throws(() => studentTQuantile(0.95, 0));
});

test("valid synthetic stable improvement uses eight-cycle df7 primary and row df31 diagnostic", () => {
  const result = analyze(cohort((cycle) => variation(cycle)));
  assert.equal(result.gate, "RESOURCE_SCREEN_NON_INCREASE");
  assert.deepEqual(result.holds, []);
  assert.equal(result.observations.length, 256);
  assert.equal(result.primaryUpperBoundCount, 6);
  assert.equal(result.metricOneSidedAlpha, 0.05 / 6);
  assert.deepEqual(result.primaryEstimands, ["mean-log-difference", "arithmetic-mean-difference"]);
  for (const metric of result.metrics) {
    assert.equal(metric.primary.count, 8);
    assert.equal(metric.primary.degreesOfFreedom, 7);
    assert.equal(metric.primary.quantileProbability, 1 - 0.05 / 6);
    assert.equal(metric.arithmeticPrimary.count, 8);
    assert.equal(metric.arithmeticPrimary.degreesOfFreedom, 7);
    assert.equal(metric.arithmeticPrimary.quantileProbability, 1 - 0.05 / 6);
    assert.ok(metric.arithmeticPrimary.upper < 0);
    assert.equal("ratio" in metric.arithmeticPrimary, false);
    assert.equal("upperRatio" in metric.arithmeticPrimary, false);
    assert.equal(metric.rowSensitivity.count, 32);
    assert.equal(metric.rowSensitivity.degreesOfFreedom, 31);
    assert.equal(metric.arithmeticRowSensitivity.degreesOfFreedom, 31);
    assert.equal(metric.pairs.length, 128);
    assert.equal(metric.cycles.length, 8);
    assert.equal(metric.drift.degreesOfFreedom, 3);
    assert.ok(metric.primary.upper < 0);
    assert.equal(metric.evidenceOfIncrease, false);
    for (const condition of metric.conditionSummaries)
      assert.equal(condition.chronologicalDelta.count, 32);
  }
});

test("neutral exact ties HOLD rather than gaining exact-zero or power credit", () => {
  const result = analyze(cohort(() => 0));
  assert.equal(result.gate, "HOLD");
  assert.equal(result.sampleCountIsPowerGuarantee, false);
  assert.equal(result.sourceReleaseCredit, false);
  assert.equal(result.holds.filter((reason) => reason.includes("zero primary variance")).length, 3);
  for (const metric of result.metrics) {
    assert.equal(metric.primary.mean, 0);
    assert.equal(metric.primary.upper, 0);
    assert.equal(metric.primary.varianceEstimable, false);
    assert.equal(metric.arithmeticPrimary.varianceEstimable, false);
    assert.equal(metric.order.excludesZero, false);
  }
  for (const constant of [-0.01, -0.1, -0.3, -Math.PI / 7, -Math.LN2]) {
    const constantNegative = analyze(cohort(() => constant));
    assert.equal(constantNegative.gate, "HOLD");
    for (const metric of constantNegative.metrics) {
      assert.equal(metric.primary.varianceEstimable, false);
      assert.equal(metric.arithmeticPrimary.varianceEstimable, false);
    }
  }
});

function highTailCohort(metric: Metric): Observation[] {
  const jitter = [-0.001, -0.002, -0.0005, -0.0015, -0.001, -0.002, -0.0005, -0.0015];
  return cohort((cycle) => variation(cycle)).map((observation) => {
    const high =
      (observation.condition === "AB" && observation.row === 0) ||
      (observation.condition === "BA" && observation.row === 1) ||
      (observation.condition === "BB" && observation.row === 2);
    const cycleJitter = jitter[observation.cycle];
    assert.notEqual(cycleJitter, undefined);
    const scale = metric === "maxRssBytes" ? 2 ** 20 : 1;
    const value =
      observation.variant === "A"
        ? scale
        : scale * (high ? 4 : 0.5) * Math.exp(cycleJitter as number);
    return { ...observation, [metric]: metric === "maxRssBytes" ? Math.round(value) : value };
  });
}

test("each arithmetic metric catches a high-tail regression that passes every original log gate", () => {
  for (const target of ["cpuSeconds", "maxRssBytes", "wallSeconds"] as const) {
    const result = analyze(highTailCohort(target));
    const targetResult = result.metrics.find((metric) => metric.metric === target);
    assert.ok(targetResult);
    for (const metric of result.metrics) {
      assert.ok(metric.primary.varianceEstimable);
      assert.ok(metric.primary.upper < 0);
      assert.ok(metric.AB.mean < 0 && metric.BA.mean < 0);
      assert.equal(metric.order.excludesZero, false);
      assert.equal(metric.controls.excludesZero, false);
      assert.equal(metric.drift.excludesZero, false);
    }
    assert.equal(result.gate, "HOLD");
    assert.ok(targetResult.sourceB.mean / targetResult.sourceA.mean > 1.37);
    assert.ok(targetResult.arithmeticPrimary.lower > 0);
    assert.equal(targetResult.arithmeticEvidenceOfIncrease, true);
    assert.ok(
      result.holds.includes(`${target}: arithmetic primary upper source-effect bound exceeds zero`),
    );
    const globalDifference = targetResult.sourceB.mean - targetResult.sourceA.mean;
    assert.ok(
      Math.abs(targetResult.arithmeticPrimary.mean - globalDifference) <
        1e-12 * targetResult.sourceA.mean,
    );
    for (const metric of result.metrics.filter((metric) => metric.metric !== target)) {
      assert.ok(metric.arithmeticPrimary.upper < 0);
    }
  }
});

test("identical unequal row patterns cannot acquire primary variance from rotated acquisition order", () => {
  const rowEffects = [-1, -(2 ** -53), -(2 ** -53), -(2 ** -53)];
  assert.notEqual(
    rowEffects.reduce((sum, value) => sum + value, 0),
    [...rowEffects].reverse().reduce((sum, value) => sum + value, 0),
  );
  const observations = cohort(() => 0).map((observation) => {
    const effect = rowEffects[observation.row];
    assert.notEqual(effect, undefined);
    if (observation.variant === "A") return observation;
    const factor = Math.exp(effect as number);
    return {
      ...observation,
      cpuSeconds: 2 * factor,
      wallSeconds: 2.2 * factor,
      maxRssBytes: Math.round(128 * 1024 * 1024 * factor),
    };
  });
  const result = analyze(observations);
  assert.equal(result.gate, "HOLD");
  for (const metric of result.metrics) {
    assert.equal(new Set(metric.cycles.map((cycle) => cycle.sourceEffect)).size, 1);
    assert.equal(new Set(metric.cycles.map((cycle) => cycle.arithmeticSourceEffect)).size, 1);
    assert.equal(metric.primary.sampleVariance, 0);
    assert.equal(metric.arithmeticPrimary.sampleVariance, 0);
    assert.equal(metric.primary.varianceEstimable, false);
    assert.equal(metric.arithmeticPrimary.varianceEstimable, false);
  }
});

test("source increase, a positive source order, and drift each force HOLD", () => {
  const increased = analyze(cohort((cycle) => -variation(cycle)));
  assert.equal(increased.gate, "HOLD");
  assert.ok(increased.metrics.every((metric) => metric.evidenceOfIncrease));
  const order = analyze(
    cohort((cycle, condition) => variation(cycle) + (condition === "BA" ? 0.03 : 0)),
  );
  assert.equal(order.gate, "HOLD");
  assert.ok(order.holds.some((reason) => reason.includes("AB or BA")));
  assert.ok(order.holds.some((reason) => reason.includes("order interval")));
  const drift = analyze(cohort((cycle) => variation(cycle) + (cycle < 4 ? -0.001 : -0.04)));
  assert.equal(drift.gate, "HOLD");
  assert.ok(drift.holds.some((reason) => reason.includes("drift interval")));
  const controlWork = cohort((cycle) => variation(cycle)).map((observation) => {
    if (observation.condition !== "AA" || observation.processPosition !== 1) return observation;
    return {
      ...observation,
      cpuSeconds: observation.cpuSeconds * 1.03,
      wallSeconds: observation.wallSeconds * 1.03,
      maxRssBytes: Math.round(observation.maxRssBytes * 1.03),
    };
  });
  const controls = analyze(controlWork);
  assert.equal(controls.gate, "HOLD");
  assert.ok(controls.holds.some((reason) => reason.includes("control interval")));
});

test("missing, duplicated, reordered, relabeled and nonfinite work refuses analysis", () => {
  const valid = cohort((cycle) => variation(cycle));
  validateObservations(valid);
  const first = valid[0];
  const second = valid[1];
  assert.ok(first && second);
  for (const invalid of [
    valid.slice(1),
    [...valid, first],
    [second, first, ...valid.slice(2)],
    [{ ...first, variant: "B" as const }, ...valid.slice(1)],
    [{ ...first, cycle: 9 }, ...valid.slice(1)],
    [{ ...first, maxRssBytes: 1.5 }, ...valid.slice(1)],
    ...[NaN, Infinity, 0, -1].map((cpuSeconds) => [{ ...first, cpuSeconds }, ...valid.slice(1)]),
  ])
    assert.throws(() => analyze(invalid));
});

test("descriptive summaries preserve every sign, extrema and an even-sample median", () => {
  assert.deepEqual(summarize([-3, 0, 1, 4]), {
    count: 4,
    values: [-3, 0, 1, 4],
    mean: 0.5,
    median: 0.5,
    minimum: -3,
    maximum: 4,
    positive: 2,
    negative: 1,
    tied: 1,
  });
});
