import assert from "node:assert/strict";
import { schedule, SPEC } from "./design.ts";
import type { Condition, Variant } from "./design.ts";

export interface Observation {
  readonly cycle: number;
  readonly row: number;
  readonly pairPosition: number;
  readonly processPosition: 0 | 1;
  readonly condition: Condition;
  readonly variant: Variant;
  readonly cpuSeconds: number;
  readonly wallSeconds: number;
  readonly maxRssBytes: number;
}

export const METRICS = ["cpuSeconds", "maxRssBytes", "wallSeconds"] as const;
export type Metric = (typeof METRICS)[number];
const FAMILY_ALPHA = 0.05;
const PRIMARY_ESTIMANDS = ["mean-log-difference", "arithmetic-mean-difference"] as const;
const PRIMARY_BOUND_COUNT = METRICS.length * PRIMARY_ESTIMANDS.length;
const METRIC_ALPHA = FAMILY_ALPHA / PRIMARY_BOUND_COUNT;
const DIAGNOSTIC_ALPHA = 0.01;

function needed<T>(value: T | undefined): T {
  assert.notEqual(value, undefined);
  return value as T;
}

function mean(values: readonly number[]): number {
  assert.ok(values.length > 0);
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function variance(values: readonly number[]): number {
  assert.ok(values.length > 1);
  // Translation makes a repeated identical value have exactly zero variance,
  // even if summing that value repeatedly would round its computed mean.
  const anchor = needed(values[0]);
  const translated = values.map((value) => value - anchor);
  const average = mean(translated);
  return translated.reduce((sum, value) => sum + (value - average) ** 2, 0) / (values.length - 1);
}

export function summarize(values: readonly number[]) {
  assert.ok(values.length > 0 && values.every(Number.isFinite));
  const ordered = [...values].sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  const median =
    ordered.length % 2 === 0
      ? (needed(ordered[middle - 1]) + needed(ordered[middle])) / 2
      : needed(ordered[middle]);
  return {
    count: values.length,
    values: [...values],
    mean: mean(values),
    median,
    minimum: needed(ordered[0]),
    maximum: needed(ordered.at(-1)),
    positive: values.filter((value) => value > 0).length,
    negative: values.filter((value) => value < 0).length,
    tied: values.filter((value) => value === 0).length,
  };
}

// Lanczos log-gamma followed by the regularized incomplete-beta continued
// fraction. No table, native math dependency, sampled quantile or data fitting.
function logGamma(value: number): number {
  const coefficients = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.984369578019572e-6,
    1.5056327351493116e-7,
  ];
  if (value < 0.5)
    return Math.log(Math.PI) - Math.log(Math.sin(Math.PI * value)) - logGamma(1 - value);
  const z = value - 1;
  let total = needed(coefficients[0]);
  for (let index = 1; index < coefficients.length; index++)
    total += needed(coefficients[index]) / (z + index);
  const t = z + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(total);
}

function betaFraction(a: number, b: number, x: number): number {
  const tiny = 1e-300;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < tiny) d = tiny;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 10000; m++) {
    const twice = 2 * m;
    let term = (m * (b - m) * x) / ((a - 1 + twice) * (a + twice));
    d = 1 + term * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + term / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    h *= d * c;
    term = -((a + m) * (a + b + m) * x) / ((a + twice) * (a + 1 + twice));
    d = 1 + term * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + term / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) <= 4 * Number.EPSILON) return h;
  }
  throw new Error("incomplete-beta evaluation failed to converge");
}

function regularizedBeta(x: number, a: number, b: number): number {
  if (x === 0) return 0;
  if (x === 1) return 1;
  const scale = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log1p(-x),
  );
  return x < (a + 1) / (a + b + 2)
    ? (scale * betaFraction(a, b, x)) / a
    : 1 - (scale * betaFraction(b, a, 1 - x)) / b;
}

export function studentTCdf(value: number, degreesOfFreedom: number): number {
  assert.ok(Number.isFinite(value));
  assert.ok(Number.isInteger(degreesOfFreedom) && degreesOfFreedom > 0);
  if (value === 0) return 0.5;
  const tail =
    0.5 *
    regularizedBeta(degreesOfFreedom / (degreesOfFreedom + value ** 2), degreesOfFreedom / 2, 0.5);
  return value > 0 ? 1 - tail : tail;
}

export function studentTQuantile(probability: number, degreesOfFreedom: number): number {
  assert.ok(Number.isFinite(probability) && probability > 0 && probability < 1);
  assert.ok(Number.isInteger(degreesOfFreedom) && degreesOfFreedom > 0);
  if (probability === 0.5) return 0;
  if (probability < 0.5) return -studentTQuantile(1 - probability, degreesOfFreedom);
  let low = 0;
  let high = 1;
  while (studentTCdf(high, degreesOfFreedom) < probability) {
    high *= 2;
    assert.ok(high < 2 ** 50, "Student-t quantile could not be bracketed");
  }
  for (let iteration = 0; iteration < 160; iteration++) {
    const middle = (low + high) / 2;
    if (middle === low || middle === high) break;
    if (studentTCdf(middle, degreesOfFreedom) < probability) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

function effectInterval(values: readonly number[], alpha: number, twoSided: boolean) {
  const sampleVariance = variance(values);
  const standardError = Math.sqrt(sampleVariance / values.length);
  const degreesOfFreedom = values.length - 1;
  const quantileProbability = 1 - alpha / (twoSided ? 2 : 1);
  const criticalValue = studentTQuantile(quantileProbability, degreesOfFreedom);
  const estimate = mean(values);
  const halfWidth = criticalValue * standardError;
  return {
    ...summarize(values),
    sampleVariance,
    standardError,
    degreesOfFreedom,
    quantileProbability,
    criticalValue,
    confidence: 1 - alpha,
    sides: twoSided ? "two-sided" : "one-sided-upper-primary; lower descriptive",
    lower: estimate - halfWidth,
    upper: estimate + halfWidth,
    varianceEstimable: sampleVariance > 0,
  };
}

function logEffectInterval(values: readonly number[], alpha: number, twoSided: boolean) {
  const interval = effectInterval(values, alpha, twoSided);
  return {
    ...interval,
    ratio: Math.exp(interval.mean),
    upperRatio: Math.exp(interval.upper),
  };
}

function stabilityInterval(values: readonly number[]) {
  const interval = logEffectInterval(values, DIAGNOSTIC_ALPHA, true);
  return { ...interval, excludesZero: interval.lower > 0 || interval.upper < 0 };
}

function driftInterval(cycleEffects: readonly number[]) {
  assert.equal(cycleEffects.length, 8);
  const first = cycleEffects.slice(0, 4);
  const last = cycleEffects.slice(4);
  const estimate = mean(last) - mean(first);
  const standardError = Math.sqrt(variance(first) / 4 + variance(last) / 4);
  // Fixed conservative df=3, rather than selecting Welch's estimated df after
  // observing the two half-cycle variances. This is a stability diagnostic.
  const degreesOfFreedom = 3;
  const criticalValue = studentTQuantile(1 - DIAGNOSTIC_ALPHA / 2, degreesOfFreedom);
  const halfWidth = criticalValue * standardError;
  return {
    first: summarize(first),
    last: summarize(last),
    estimate,
    standardError,
    degreesOfFreedom,
    criticalValue,
    confidence: 1 - DIAGNOSTIC_ALPHA,
    lower: estimate - halfWidth,
    upper: estimate + halfWidth,
    varianceEstimable: standardError > 0,
    excludesZero: estimate - halfWidth > 0 || estimate + halfWidth < 0,
  };
}

export function validateObservations(observations: readonly Observation[]): void {
  assert.equal(observations.length, 256, "the complete fixed measured cohort is required");
  let index = 0;
  for (const block of schedule()) {
    for (const [pairPosition, condition] of block.conditions.entries()) {
      for (const processPosition of [0, 1] as const) {
        const observation = needed(observations[index++]);
        assert.equal(observation.cycle, block.cycle, "cycle/order changed");
        assert.equal(observation.row, block.row, "row/order changed");
        assert.equal(observation.pairPosition, pairPosition, "pair position/order changed");
        assert.equal(observation.processPosition, processPosition, "within-pair order changed");
        assert.equal(observation.condition, condition, "condition/order changed");
        assert.equal(
          observation.variant,
          block.variants[pairPosition * 2 + processPosition],
          "actual source differs from planned source",
        );
        for (const metric of METRICS) {
          assert.ok(
            Number.isFinite(observation[metric]) && observation[metric] > 0,
            `${metric} must be positive and finite`,
          );
        }
        assert.ok(Number.isSafeInteger(observation.maxRssBytes), "RSS must be an exact byte count");
      }
    }
  }
}

export function analyze(observations: readonly Observation[]) {
  validateObservations(observations);
  const holds: string[] = [];
  const metrics = METRICS.map((metric) => {
    const pairs = Array.from({ length: observations.length / 2 }, (_, index) => {
      const first = needed(observations[index * 2]);
      const second = needed(observations[index * 2 + 1]);
      const chronologicalLogDelta = Math.log(second[metric]) - Math.log(first[metric]);
      return {
        cycle: first.cycle,
        row: first.row,
        condition: first.condition,
        pairPosition: first.pairPosition,
        first: first[metric],
        second: second[metric],
        chronologicalDelta: second[metric] - first[metric],
        chronologicalLogDelta,
        sourceOrientedLogEffect:
          first.condition === "AB"
            ? chronologicalLogDelta
            : first.condition === "BA"
              ? -chronologicalLogDelta
              : null,
      };
    });
    const rows = schedule().map((block) => {
      const values = observations.filter(
        (value) => value.cycle === block.cycle && value.row === block.row,
      );
      const sourceEffect =
        mean(
          values.filter((value) => value.variant === "B").map((value) => Math.log(value[metric])),
        ) -
        mean(
          values.filter((value) => value.variant === "A").map((value) => Math.log(value[metric])),
        );
      const sourceAArithmeticMean = mean(
        values.filter((value) => value.variant === "A").map((value) => value[metric]),
      );
      const sourceBArithmeticMean = mean(
        values.filter((value) => value.variant === "B").map((value) => value[metric]),
      );
      return {
        cycle: block.cycle,
        row: block.row,
        sourceEffect,
        sourceAArithmeticMean,
        sourceBArithmeticMean,
        arithmeticSourceEffect: sourceBArithmeticMean - sourceAArithmeticMean,
      };
    });
    const cycles = Array.from({ length: SPEC.cycles }, (_, cycle) => {
      // The acquisition order rotates Williams rows. Inference always sums the
      // same row order, so identical cycles cannot acquire roundoff-only variance.
      const cycleRows = rows.filter((row) => row.cycle === cycle).sort((a, b) => a.row - b.row);
      const cyclePairs = pairs
        .filter((pair) => pair.cycle === cycle)
        .sort((a, b) => a.row - b.row || a.pairPosition - b.pairPosition);
      const conditionEffect = (condition: Condition): number =>
        mean(
          cyclePairs
            .filter((pair) => pair.condition === condition)
            .map((pair) =>
              condition === "BA" ? -pair.chronologicalLogDelta : pair.chronologicalLogDelta,
            ),
        );
      const AA = conditionEffect("AA");
      const AB = conditionEffect("AB");
      const BB = conditionEffect("BB");
      const BA = conditionEffect("BA");
      return {
        cycle,
        sourceEffect: mean(cycleRows.map((row) => row.sourceEffect)),
        sourceAArithmeticMean: mean(cycleRows.map((row) => row.sourceAArithmeticMean)),
        sourceBArithmeticMean: mean(cycleRows.map((row) => row.sourceBArithmeticMean)),
        arithmeticSourceEffect: mean(cycleRows.map((row) => row.arithmeticSourceEffect)),
        AA,
        AB,
        BB,
        BA,
        orderDifference: AB - BA,
        controlDifference: AA - BB,
      };
    });
    const primary = logEffectInterval(
      cycles.map((cycle) => cycle.sourceEffect),
      METRIC_ALPHA,
      false,
    );
    const arithmeticPrimary = effectInterval(
      cycles.map((cycle) => cycle.arithmeticSourceEffect),
      METRIC_ALPHA,
      false,
    );
    const rowSensitivity = logEffectInterval(
      rows.map((row) => row.sourceEffect),
      METRIC_ALPHA,
      false,
    );
    const arithmeticRowSensitivity = effectInterval(
      rows.map((row) => row.arithmeticSourceEffect),
      METRIC_ALPHA,
      false,
    );
    const AB = summarize(cycles.map((cycle) => cycle.AB));
    const BA = summarize(cycles.map((cycle) => cycle.BA));
    const order = stabilityInterval(cycles.map((cycle) => cycle.orderDifference));
    const controls = stabilityInterval(cycles.map((cycle) => cycle.controlDifference));
    const drift = driftInterval(cycles.map((cycle) => cycle.sourceEffect));
    if (!primary.varianceEstimable)
      holds.push(`${metric}: zero primary variance estimate; interval model unsupported`);
    if (primary.upper > 0) holds.push(`${metric}: primary upper source-effect bound exceeds zero`);
    if (!arithmeticPrimary.varianceEstimable)
      holds.push(
        `${metric}: zero arithmetic primary variance estimate; interval model unsupported`,
      );
    if (arithmeticPrimary.upper > 0)
      holds.push(`${metric}: arithmetic primary upper source-effect bound exceeds zero`);
    if (AB.mean > 0 || BA.mean > 0)
      holds.push(`${metric}: AB or BA source-oriented mean is positive`);
    if (order.excludesZero)
      holds.push(`${metric}: 99% cycle-level AB/BA order interval excludes zero`);
    if (controls.excludesZero)
      holds.push(`${metric}: 99% cycle-level AA/BB control interval excludes zero`);
    if (drift.excludesZero)
      holds.push(`${metric}: 99% fixed-df3 half-cycle drift interval excludes zero`);
    return {
      metric,
      sourceA: summarize(
        observations.filter((value) => value.variant === "A").map((value) => value[metric]),
      ),
      sourceB: summarize(
        observations.filter((value) => value.variant === "B").map((value) => value[metric]),
      ),
      pairs,
      conditionSummaries: (["AA", "AB", "BB", "BA"] as const).map((condition) => ({
        condition,
        chronologicalDelta: summarize(
          pairs
            .filter((pair) => pair.condition === condition)
            .map((pair) => pair.chronologicalDelta),
        ),
        chronologicalLogDelta: summarize(
          pairs
            .filter((pair) => pair.condition === condition)
            .map((pair) => pair.chronologicalLogDelta),
        ),
      })),
      rows,
      cycles,
      primary,
      arithmeticPrimary,
      rowSensitivity,
      arithmeticRowSensitivity,
      AB,
      BA,
      order,
      controls,
      drift,
      logEvidenceOfIncrease: primary.lower > 0,
      arithmeticEvidenceOfIncrease: arithmeticPrimary.lower > 0,
      evidenceOfIncrease: primary.lower > 0 || arithmeticPrimary.lower > 0,
    };
  });
  return {
    schema: "vize.oxlint.balanced-resource-analysis.v1",
    primaryUnit: "eight complete cycles; df7",
    sensitivityOnly: "32 row effects; df31; no acceptance credit",
    familywiseOneSidedConfidence: 1 - FAMILY_ALPHA,
    primaryEstimands: PRIMARY_ESTIMANDS,
    primaryUpperBoundCount: PRIMARY_BOUND_COUNT,
    metricOneSidedAlpha: METRIC_ALPHA,
    regressionMargin: 0,
    diagnosticTwoSidedConfidence: 1 - DIAGNOSTIC_ALPHA,
    halfCycleDiagnostic: "last4 minus first4; independent-half SE; fixed conservative df3",
    zeroPrimaryVariance:
      "HOLD for either estimand, including exact ties or constant negative effects",
    cycleSummationOrder: "canonical row number for both estimands and condition diagnostics",
    sampleCountIsPowerGuarantee: false,
    sourceReleaseCredit: false,
    observations: [...observations],
    metrics,
    holds,
    gate: holds.length > 0 ? "HOLD" : "RESOURCE_SCREEN_NON_INCREASE",
  };
}
