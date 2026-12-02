import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { evaluateDecision, type DecisionSeries } from "./cache-campaign-decision.ts";
import { readGate, type GateReceipt, type VerifiedGate } from "./cache-campaign-gates.ts";
import { encoded, sha } from "./cache-campaign-schema.ts";
import { medianRatioUpperBound, upperOrderStatistic } from "./cache-campaign-statistics.ts";
import { frozen } from "./cache-campaign-fixtures.ts";

function decisionFixture(
  run: (
    series: DecisionSeries[],
    gates: { custody: VerifiedGate; correctness: VerifiedGate },
    root: string,
  ) => void,
): void {
  const root = mkdtempSync(join(tmpdir(), "decision-controls-"));
  try {
    const proof = join(root, "unit-test-evidence.txt");
    writeFileSync(proof, "typed mock evidence, not native qualification\n");
    const evidence = [
      { path: proof, bytes: readFileSync(proof).byteLength, sha256: sha(readFileSync(proof)) },
    ];
    const gates = (gate: GateReceipt["gate"]): VerifiedGate => {
      const receipt: GateReceipt = {
        schema: 1,
        gate,
        status: "PASS",
        campaign: frozen.id,
        baseSource: frozen.baseSource,
        headSource: frozen.headSource,
        planCanonicalSha256: sha(encoded(frozen)),
        evidence,
      };
      const path = join(root, `${gate}.json`);
      writeFileSync(path, JSON.stringify(receipt));
      return readGate(path, gate, frozen);
    };
    const series: DecisionSeries[] = [];
    for (const lane of frozen.lanes)
      for (const mode of frozen.modes)
        for (const caseName of ["candidate", "base-control", "head-control"] as const)
          series.push({
            lane,
            mode,
            case: caseName,
            pairs: Array.from({ length: 24 }, (_, index) => ({
              index,
              aNs: 10000,
              bNs: caseName === "candidate" ? 9000 : 1000000,
            })),
            rssPairs: Array.from({ length: 12 }, (_, index) => ({
              index,
              aBytes: 1000000,
              bBytes: caseName === "candidate" ? 900000 : 100000000,
            })),
          });
    run(series, { custody: gates("custody"), correctness: gates("correctness") }, root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("exact median bounds use ranks nineteen and eleven at alpha one over two hundred forty", () => {
  assert.deepEqual(upperOrderStatistic(24), { rank: 19, tail: 55455n, outcomes: 16777216n });
  assert.deepEqual(upperOrderStatistic(12), { rank: 11, tail: 13n, outcomes: 4096n });
  assert.throws(() => upperOrderStatistic(7), /too small/u);
  assert.deepEqual(upperOrderStatistic(8), { rank: 8, tail: 1n, outcomes: 256n });
  let failures = 0;
  for (let mask = 0; mask < 4096; mask++) {
    const below = mask.toString(2).replaceAll("0", "").length;
    if (below >= 11) failures++;
  }
  assert.equal(failures, 13, "exact sign enumeration must match the retained binomial tail");
});

test("ratio ordering and zero margin use exact integer comparisons without rounding offsets", () => {
  const samples = Array.from({ length: 8 }, (_, index) => {
    const denominator = Number.MAX_SAFE_INTEGER - 2 - index;
    return { index, denominator, numerator: denominator + 1 };
  });
  const bound = medianRatioUpperBound(samples.reverse());
  assert.equal(bound.selectedPairIndex, 7);
  assert.equal(bound.upperAtMostOne, false);
  const ties = medianRatioUpperBound(
    Array.from({ length: 24 }, (_, index) => ({ index, numerator: 10000, denominator: 10000 })),
  );
  assert.equal(ties.upperAtMostOne, true);
  assert.equal(ties.ratio, 1);
  assert.throws(
    () => medianRatioUpperBound(samples.map((sample) => ({ ...sample, index: 0 }))),
    /duplicate/u,
  );
  assert.throws(
    () =>
      medianRatioUpperBound(
        samples.map((sample) => ({ ...sample, numerator: Number.POSITIVE_INFINITY })),
      ),
    /positive exact integer/u,
  );
});

test("all twelve candidate bounds and both authenticated gates are required without AA or HH adjustment", () => {
  decisionFixture((series, gates) => {
    const positive = evaluateDecision(frozen, series, gates);
    assert.equal(positive.status, "PASS");
    assert.equal(positive.endpoints.length, 12);
    assert(positive.endpoints.every((endpoint) => endpoint.upper.upperAtMostOne));
    const changed = structuredClone(series);
    const candidate = changed.find((row) => row.case === "candidate")!;
    for (const pair of candidate.pairs.slice(18)) pair.bNs = pair.aNs + 1;
    const hold = evaluateDecision(frozen, changed, gates);
    assert.equal(hold.status, "HOLD");
    assert(hold.reasons.some((reason) => reason.includes("/wall:")));
    for (const row of changed.filter((row) => row.case !== "candidate"))
      for (const pair of row.pairs) pair.bNs = 1;
    assert.deepEqual(
      evaluateDecision(frozen, changed, gates).endpoints,
      hold.endpoints,
      "controls cannot offset a candidate endpoint",
    );
    const rss = structuredClone(series);
    for (const pair of rss.find((row) => row.case === "candidate")!.rssPairs.slice(10))
      pair.bBytes = pair.aBytes + 1;
    assert.equal(evaluateDecision(frozen, rss, gates).status, "HOLD");
    assert.equal(
      evaluateDecision(frozen, series, {
        ...gates,
        correctness: { ...gates.correctness, status: "HOLD" },
      }).status,
      "HOLD",
    );
    assert.throws(() => evaluateDecision(frozen, series.slice(1), gates), /mandatory/u);
    const missing = structuredClone(series);
    missing[0]!.pairs.pop();
    assert.throws(() => evaluateDecision(frozen, missing, gates), /24 wall/u);
    const duplicate = structuredClone(series);
    duplicate[0]!.rssPairs[1]!.index = 0;
    assert.throws(() => evaluateDecision(frozen, duplicate, gates));
  });
});

test("gate readers refuse missing files stale plans wrong sources and changed evidence bytes", () => {
  decisionFixture((series, gates, root) => {
    assert.throws(() => readGate(join(root, "absent.json"), "correctness", frozen));
    assert.throws(
      () =>
        evaluateDecision(frozen, series, {
          ...gates,
          custody: { ...gates.custody, planCanonicalSha256: "0".repeat(64) },
        }),
      /plan differs/u,
    );
    assert.throws(
      () =>
        evaluateDecision(frozen, series, {
          ...gates,
          correctness: { ...gates.correctness, headSource: "0".repeat(40) },
        }),
      /head source differs/u,
    );
    writeFileSync(gates.correctness.evidence[0]!.path, "changed evidence\n");
    assert.throws(
      () => readGate(join(root, "correctness.json"), "correctness", frozen),
      /evidence (?:length|bytes) changed/u,
    );
  });
});
