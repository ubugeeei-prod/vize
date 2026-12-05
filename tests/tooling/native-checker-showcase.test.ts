import assert from "node:assert/strict";
import { test } from "node:test";
import {
  loadResults,
  publishNativeChecking,
  validateCorpus,
} from "../../tools/benchmarks/scripts/native-checker-showcase.ts";

void test("every captured corpus preserves every checker setting and the matching projection", () => {
  const { measurement, corpora } = loadResults();
  assert.equal(measurement.runs, 7);
  assert.equal(
    corpora.reduce(
      (total, corpus) =>
        total + corpus.lanes.reduce((count, lane) => count + lane.samples.length, 0),
      0,
    ),
    336,
  );
  assert.equal(
    corpora.reduce((total, corpus) => total + corpus.plants.scenarios, 0),
    144,
  );
});

void test("changed diagnostics cannot receive a same-projection comparison", () => {
  const corpus = structuredClone(loadResults().corpora[0]);
  const lane = corpus?.lanes.find(
    (row) => row.host === "tsrs-0.23-fast" && row.variant === "vize-head",
  );
  assert.ok(corpus && lane);
  lane.fingerprint = "0".repeat(64);
  assert.throws(() => validateCorpus(corpus, 7), /same Vue projection/u);
});

void test("missing settings, cache hits and empty timing results refuse publication", () => {
  const original = loadResults().corpora[0];
  assert.ok(original);
  const missing = structuredClone(original);
  missing.lanes.pop();
  assert.throws(() => validateCorpus(missing, 7));
  for (const [column, value] of [
    [0, 0],
    [4, 1],
  ] as const) {
    const changed = structuredClone(original);
    const sample = changed.lanes[0]?.samples[0];
    assert.ok(sample);
    sample[column] = value;
    assert.throws(() => validateCorpus(changed, 7));
  }
});

void test("a missed planted error or collateral change cannot earn coverage", () => {
  const original = loadResults().corpora[0];
  assert.ok(original);
  for (const field of ["exact", "collateralAdded", "collateralRemoved"] as const) {
    const changed = structuredClone(original);
    const host = changed.plants.hosts.tsrs;
    assert.ok(host);
    host[field] = field === "exact" ? 0 : 1;
    assert.throws(() => validateCorpus(changed, 7));
  }
});

void test("published tables and responsive figures match the retained samples", async () => {
  await publishNativeChecking(true);
});
