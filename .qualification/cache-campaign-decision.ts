/** Prospective candidate-only decision; controls never offset or adjust an endpoint. */
import assert from "node:assert/strict";
import { bindGate, type VerifiedGate } from "./cache-campaign-gates.ts";
import { medianRatioUpperBound, type MedianUpperBound } from "./cache-campaign-statistics.ts";
import {
  natural,
  object,
  type CampaignPlan,
  type CaseName,
  type Lane,
  type Mode,
} from "./cache-campaign-schema.ts";

export interface DecisionSeries {
  lane: Lane;
  mode: Mode;
  case: CaseName;
  pairs: { index: number; aNs: number; bNs: number }[];
  rssPairs: { index: number; aBytes: number; bBytes: number }[];
}
export interface DecisionEndpoint {
  lane: Lane;
  mode: Mode;
  metric: "wall" | "rss";
  upper: MedianUpperBound;
}
export interface DecisionReport {
  status: "PASS" | "HOLD";
  campaign: string;
  baseSource: string;
  headSource: string;
  endpoints: DecisionEndpoint[];
  reasons: string[];
  gates: { custody: VerifiedGate; correctness: VerifiedGate };
  familywiseAlpha: { numerator: 1; denominator: 20 };
  perEndpointAlpha: { numerator: 1; denominator: 240 };
  zeroMarginRatio: 1;
  controls: "descriptive-only-no-cross-case-adjustment";
  assumptions: string[];
  automaticMergeDecision: false;
}

export function parseDecisionSeries(value: unknown, plan: CampaignPlan): DecisionSeries[] {
  object(value, "measurement summary must be an object");
  assert.equal(value.campaign, plan.id);
  assert.deepEqual(value.normalSources, { base: plan.baseSource, head: plan.headSource });
  assert(Array.isArray(value.results));
  return value.results.map((entry: unknown) => {
    object(entry, "summary series must be an object");
    assert(
      entry.lane === "check-1" || entry.lane === "check-max" || entry.lane === "check-1-advisory",
    );
    assert(entry.mode === "fresh" || entry.mode === "primed");
    assert(
      entry.case === "candidate" || entry.case === "base-control" || entry.case === "head-control",
    );
    assert(Array.isArray(entry.pairs) && Array.isArray(entry.rssPairs));
    const pairs = entry.pairs.map((pair: unknown) => {
      object(pair, "wall pair must be an object");
      natural(pair.index, "invalid wall pair index");
      natural(pair.aNs, "invalid wall numerator");
      natural(pair.bNs, "invalid wall denominator");
      return { index: pair.index, aNs: pair.aNs, bNs: pair.bNs };
    });
    const rssPairs = entry.rssPairs.map((pair: unknown) => {
      object(pair, "RSS pair must be an object");
      natural(pair.index, "invalid RSS pair index");
      natural(pair.aBytes, "invalid RSS numerator");
      natural(pair.bBytes, "invalid RSS denominator");
      return { index: pair.index, aBytes: pair.aBytes, bBytes: pair.bBytes };
    });
    return { lane: entry.lane, mode: entry.mode, case: entry.case, pairs, rssPairs };
  });
}

export function evaluateDecision(
  plan: CampaignPlan,
  series: readonly DecisionSeries[],
  gates: DecisionReport["gates"],
): DecisionReport {
  assert.equal(plan.pairs, 24, "prospective wall schedule changed");
  assert.equal(plan.rssPairs, 12, "prospective RSS schedule changed");
  assert.deepEqual(plan.lanes, ["check-1", "check-max", "check-1-advisory"]);
  assert.deepEqual(plan.modes, ["fresh", "primed"]);
  assert.equal(series.length, 18, "all candidate and descriptive-control series are mandatory");
  for (const gate of ["custody", "correctness"] as const) {
    assert.equal(gates[gate].verified, true);
    bindGate(gates[gate], gate, plan);
  }
  const endpoints: DecisionEndpoint[] = [],
    reasons: string[] = [];
  for (const lane of plan.lanes)
    for (const mode of plan.modes)
      for (const caseName of ["candidate", "base-control", "head-control"] as const) {
        const selected = series.filter(
          (entry) => entry.lane === lane && entry.mode === mode && entry.case === caseName,
        );
        assert.equal(selected.length, 1, "missing or duplicate decision series");
        const row = selected[0]!;
        assert.equal(row.pairs.length, 24, "all 24 wall pairs are required");
        assert.equal(row.rssPairs.length, 12, "all 12 RSS pairs are required");
        assert.deepEqual(
          row.pairs.map((pair) => pair.index).sort((a, b) => a - b),
          Array.from({ length: 24 }, (_, index) => index),
        );
        assert.deepEqual(
          row.rssPairs.map((pair) => pair.index).sort((a, b) => a - b),
          Array.from({ length: 12 }, (_, index) => index),
        );
        for (const pair of row.pairs)
          assert(
            Number.isSafeInteger(pair.aNs) &&
              pair.aNs > 0 &&
              Number.isSafeInteger(pair.bNs) &&
              pair.bNs > 0,
            "invalid wall pair",
          );
        for (const pair of row.rssPairs)
          assert(
            Number.isSafeInteger(pair.aBytes) &&
              pair.aBytes > 0 &&
              Number.isSafeInteger(pair.bBytes) &&
              pair.bBytes > 0,
            "invalid RSS pair",
          );
        if (caseName !== "candidate") continue;
        endpoints.push({
          lane,
          mode,
          metric: "wall",
          upper: medianRatioUpperBound(
            row.pairs.map((pair) => ({
              index: pair.index,
              numerator: pair.bNs,
              denominator: pair.aNs,
            })),
          ),
        });
        endpoints.push({
          lane,
          mode,
          metric: "rss",
          upper: medianRatioUpperBound(
            row.rssPairs.map((pair) => ({
              index: pair.index,
              numerator: pair.bBytes,
              denominator: pair.aBytes,
            })),
          ),
        });
      }
  assert.equal(endpoints.length, 12);
  for (const endpoint of endpoints)
    if (!endpoint.upper.upperAtMostOne)
      reasons.push(
        `${endpoint.lane}/${endpoint.mode}/${endpoint.metric}: exact upper bound exceeds one`,
      );
  for (const gate of ["custody", "correctness"] as const)
    if (gates[gate].status !== "PASS") reasons.push(`${gate} gate is HOLD`);
  return {
    status: reasons.length ? "HOLD" : "PASS",
    campaign: plan.id,
    baseSource: plan.baseSource,
    headSource: plan.headSource,
    endpoints,
    reasons,
    gates,
    familywiseAlpha: { numerator: 1, denominator: 20 },
    perEndpointAlpha: { numerator: 1, denominator: 240 },
    zeroMarginRatio: 1,
    controls: "descriptive-only-no-cross-case-adjustment",
    assumptions: [...plan.decision.assumptions],
    automaticMergeDecision: false,
  };
}
