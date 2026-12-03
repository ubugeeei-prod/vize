/** Exact ranks on integer paired ratios. This module never grants merge or performance authority. */
import assert from "node:assert/strict";
import {
  COMPARISONS,
  PROJECTS,
  readFrozenSchedule,
  type Comparison,
  type Project,
} from "./schedule.ts";
const FIXED_ROWS = readFrozenSchedule();

export const METRICS = [
  "criticalRpcNs",
  "createdDefinitionRpcNs",
  "serverLifetimeNs",
  "sampledRootMaxRssKiB",
  "sampledTreeMaxRssKiB",
] as const;
export type Metric = (typeof METRICS)[number];
export interface Sample {
  id: string;
  values: Record<Metric, string>;
  originalPassed: boolean;
  custodyPassed: boolean;
}
export interface Ratio {
  numerator: bigint;
  denominator: bigint;
}
export const compareRatios = (left: Ratio, right: Ratio): number => {
  const delta = left.numerator * right.denominator - right.numerator * left.denominator;
  return delta < 0n ? -1 : delta > 0n ? 1 : 0;
};
const encodeRatio = (value: Ratio) => ({
  numerator: value.numerator.toString(),
  denominator: value.denominator.toString(),
});
const positive = (text: string): bigint => {
  assert.match(text, /^[1-9][0-9]*$/u);
  return BigInt(text);
};
export function binomialUpperNumerator(n: number, rank: number): bigint {
  assert(Number.isInteger(n) && n >= 1 && Number.isInteger(rank) && rank >= 1 && rank <= n);
  let choose = 1n,
    total = 0n;
  for (let count = 0; count <= n; count += 1) {
    if (count >= rank) total += choose;
    if (count < n) choose = (choose * BigInt(n - count)) / BigInt(count + 1);
  }
  return total;
}

function series(
  samples: ReadonlyMap<string, Sample>,
  project: Project,
  comparison: Comparison,
  metric: Metric,
): Ratio[] {
  const selected = FIXED_ROWS.filter(
    (row) => row.project === project && row.comparison === comparison,
  );
  const ratios: Ratio[] = [];
  for (let chunk = 1; chunk <= 12; chunk += 1) {
    const pair = selected.filter((row) => row.chunk === chunk);
    const numerator = pair.find((row) => row.side === "numerator"),
      denominator = pair.find((row) => row.side === "denominator");
    assert(numerator && denominator);
    const n = samples.get(numerator.id),
      d = samples.get(denominator.id);
    assert(n && d);
    ratios.push({ numerator: positive(n.values[metric]), denominator: positive(d.values[metric]) });
  }
  assert.equal(ratios.length, 12);
  return ratios.sort(compareRatios);
}

export function decide(input: readonly Sample[], allExternalGatesPassed: boolean) {
  const schedule = FIXED_ROWS,
    expected = new Set(schedule.map((row) => row.id));
  assert.equal(input.length, 144, "all fixed rows are required; no subset statistics");
  assert.deepEqual(
    input.map((sample) => sample.id),
    schedule.map((row) => row.id),
    "aggregate must retain the literal assignment order",
  );
  const samples = new Map(input.map((sample) => [sample.id, sample]));
  assert.equal(samples.size, 144, "duplicate or substituted samples cannot satisfy custody");
  for (const [id, sample] of samples) {
    assert(expected.has(id));
    assert.equal(sample.originalPassed, true);
    assert.equal(sample.custodyPassed, true);
    assert.deepEqual(Object.keys(sample.values).sort(), [...METRICS].sort());
    for (const metric of METRICS) positive(sample.values[metric]);
  }
  assert.equal(binomialUpperNumerator(12, 11), 13n);
  assert(13n * 200n <= 4096n, "fixed rank satisfies per-endpoint alpha1/200");
  const endpoints = PROJECTS.flatMap((project) =>
    METRICS.map((metric) => {
      const ratios = series(samples, project, "candidate", metric),
        lower = ratios[1],
        upper = ratios[10];
      assert(lower && upper);
      return {
        project,
        metric,
        n: 12,
        descriptiveLowerRank: 2,
        upperRank: 11,
        descriptiveLowerOrderStatistic: encodeRatio(lower),
        upper: encodeRatio(upper),
        upperAtMostOne: upper.numerator <= upper.denominator,
      };
    }),
  );
  assert.equal(endpoints.length, 10);
  const controls = PROJECTS.flatMap((project) =>
    COMPARISONS.filter((comparison) => comparison !== "candidate").flatMap((comparison) =>
      METRICS.map((metric) => ({
        project,
        comparison,
        metric,
        interpretation: "descriptive; no adjustment or offset",
        sortedPairedRatios: series(samples, project, comparison, metric).map(encodeRatio),
      })),
    ),
  );
  const allUpperBoundsMet = endpoints.every((value) => value.upperAtMostOne);
  return {
    schema: "vize.uncached-normal-wire.prospective-decision.v1",
    observations: 144,
    primaryEndpoints: 10,
    familyAlpha: { numerator: 1, denominator: 20 },
    perEndpointAlpha: { numerator: 1, denominator: 200 },
    actualOneSidedTail: { numerator: 13, denominator: 4096 },
    estimand: "median of paired head/base ratios for each pinned host/workload endpoint",
    assumptions:
      "Independent paired observations with common median-sign probability are assumed, not established by balance, exchangeability, serial order or runner allocation; nominal coverage is conditional on this model.",
    numericalState:
      allUpperBoundsMet && allExternalGatesPassed ? "BOUNDS_MET_PENDING_ROOT_REVIEW" : "HOLD",
    allExternalGatesPassed,
    noConfirmedRegression: allUpperBoundsMet && allExternalGatesPassed ? true : null,
    lowerOrderStatisticScope:
      "Descriptive only. No additional directional family or confidence-based regression claim is made from rank2.",
    allUpperBoundsMet,
    rootReviewRequired: true,
    performanceQualified: false,
    mergeEligible: false,
    endpoints,
    controls,
  } as const;
}
