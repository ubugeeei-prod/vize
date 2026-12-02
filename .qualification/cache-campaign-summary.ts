import assert from "node:assert/strict";
import type { CampaignPlan, CaseName, Lane, Mode, Side } from "./cache-campaign-schema.ts";
import type { Observation } from "./cache-campaign.ts";
import { stableReceipts } from "./cache-campaign-cache.ts";
import { advisorySummaryTemplate } from "./cache-campaign-advisory.ts";

export interface Pair {
  index: number;
  aNs: number;
  bNs: number;
  bOverA: number;
}
export interface RssPair {
  index: number;
  aBytes: number;
  bBytes: number;
  bOverA: number;
}
export interface Result {
  lane: Lane;
  mode: Mode;
  case: CaseName;
  pairs: Pair[];
  rssBytes: Record<Side, number[]>;
  rssPairs: RssPair[];
  rssScope: string;
  aMedianMs: number;
  bMedianMs: number;
  pairedMedianRatio: number;
  reporting: "json" | "default+untimed-json-authentication";
  formatAuthenticationCount: number;
}

function median(values: number[]): number {
  assert(values.length > 0);
  const sorted = [...values].sort((a, b) => a - b),
    middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

export function summarize(plan: CampaignPlan, raw: readonly Observation[]): Result[] {
  const cases: CaseName[] = ["candidate", "base-control", "head-control"];
  const primary = raw.filter((row) => row.kind === "primary");
  const authentication = raw.filter((row) => row.kind === "format-authentication");
  const advisory = primary.filter((row) => row.lane === "check-1-advisory");
  assert.equal(
    authentication.length,
    advisory.length,
    "missing or duplicate format authentication",
  );
  for (const row of advisory) {
    assert.equal(
      row.defaultSummary,
      advisorySummaryTemplate(plan.corpus),
      "default summary authentication missing",
    );
    const probes = authentication.filter((probe) => probe.authenticationFor === row.rawDir);
    assert.equal(probes.length, 1, "missing or duplicate format authentication");
    const probe = probes[0]!;
    assert.equal(probe.authenticationFor, row.rawDir);
    assert.equal(row.authenticationRawDir, probe.rawDir);
    for (const key of [
      "lane",
      "mode",
      "case",
      "side",
      "role",
      "phase",
      "index",
      "cacheRoot",
      "cwdPhysical",
    ] as const)
      assert.deepEqual(probe[key], row[key], "format probe changed invocation context");
    assert.deepEqual(probe.command, [...row.command, "--format", "json"]);
    assert.deepEqual(probe.environment, row.environment);
    assert.equal(probe.maxRssBytes, undefined, "format authentication entered RSS sample");
    assert.equal(probe.packetSha256, plan.corpus.packetSha256);
    assert.equal(row.authenticatedPacketSha256, plan.corpus.packetSha256);
    assert(row.after && probe.after);
    stableReceipts(row.after, probe.before);
    stableReceipts(probe.before, probe.after);
  }
  const results: Result[] = [];
  for (const lane of plan.lanes)
    for (const mode of plan.modes)
      for (const caseName of cases) {
        const pairs: Pair[] = [];
        for (let index = 0; index < plan.pairs; index++) {
          const selected = primary.filter(
            (row) =>
              row.lane === lane &&
              row.mode === mode &&
              row.case === caseName &&
              row.phase === "timing" &&
              row.index === index,
          );
          assert.equal(selected.length, 2, "missing or duplicate timed pair");
          const a = selected.find((row) => row.side === 0),
            b = selected.find((row) => row.side === 1);
          assert(a && b && a.elapsedNs > 0 && b.elapsedNs > 0, "missing pair side");
          pairs.push({
            index,
            aNs: a.elapsedNs,
            bNs: b.elapsedNs,
            bOverA: b.elapsedNs / a.elapsedNs,
          });
        }
        const rss = (side: Side): number[] => {
          const samples = primary.filter(
            (row) =>
              row.lane === lane &&
              row.mode === mode &&
              row.case === caseName &&
              row.phase === "rss" &&
              row.side === side,
          );
          const count = plan.rssPairs;
          assert.equal(samples.length, count, "missing or duplicate RSS observation");
          assert.deepEqual(
            samples.map((row) => row.index).sort((a, b) => a - b),
            Array.from({ length: count }, (_, index) => index),
            "missing or duplicate RSS sample index",
          );
          return samples.map((row) => {
            assert(
              row.maxRssBytes !== undefined &&
                Number.isSafeInteger(row.maxRssBytes) &&
                row.maxRssBytes > 0,
              "invalid RSS observation",
            );
            return row.maxRssBytes;
          });
        };
        const aRss = rss(0),
          bRss = rss(1);
        results.push({
          lane,
          mode,
          case: caseName,
          pairs,
          rssBytes: { 0: aRss, 1: bRss },
          rssPairs: aRss.map((aBytes, index) => ({
            index,
            aBytes,
            bBytes: bRss[index]!,
            bOverA: bRss[index]! / aBytes,
          })),
          rssScope:
            "balanced separate GNU-time individual-process/waited-child maxima for every case; not simultaneous tree sum",
          aMedianMs: median(pairs.map((row) => row.aNs)) / 1e6,
          bMedianMs: median(pairs.map((row) => row.bNs)) / 1e6,
          pairedMedianRatio: median(pairs.map((row) => row.bOverA)),
          reporting: lane === "check-1-advisory" ? "default+untimed-json-authentication" : "json",
          formatAuthenticationCount: authentication.filter(
            (row) => row.lane === lane && row.mode === mode && row.case === caseName,
          ).length,
        });
      }
  return results;
}
