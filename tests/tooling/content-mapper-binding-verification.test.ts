import assert from "node:assert/strict";
import { test } from "node:test";

import {
  checkExpiry,
  fetchWithRetry,
  type FetchResult,
  renderBindingSummary,
  retryableFetchFailure,
} from "../../tools/support/compat/v1/binding-verification.ts";

const result = (status: number, stderr = ""): FetchResult => ({
  status,
  stdout: Buffer.from(status === 0 ? "ok" : ""),
  stderr: Buffer.from(stderr),
});

void test("only transport failures and server answers are retryable", () => {
  for (const final of ["HTTP 404: Not Found", "HTTP 410: Gone", "HTTP 403: Forbidden", "HTTP 401"])
    assert.equal(retryableFetchFailure(final), false, final);
  for (const transient of [
    "HTTP 500: Internal Server Error",
    "HTTP 502: Bad Gateway",
    "HTTP 429: Too Many Requests",
    "HTTP 408: Request Timeout",
    "stream error: stream ID 1; CANCEL; received from peer",
    "read tcp: connection reset by peer",
    "",
  ])
    assert.equal(retryableFetchFailure(transient), true, transient);
});

void test("a transient failure is retried with backoff at most three times", () => {
  const delays: number[] = [];
  let calls = 0;
  const last = fetchWithRetry(
    "logs",
    () => {
      calls += 1;
      return result(1, "stream error: stream ID 1; CANCEL");
    },
    { sleep: (ms) => delays.push(ms), log: () => {} },
  );
  assert.equal(calls, 3);
  assert.deepEqual(delays, [5_000, 10_000]);
  assert.equal(last.status, 1, "the last failure is returned, never hidden");
});

void test("a fetch that recovers returns its success", () => {
  const answers = [result(1, "HTTP 502: Bad Gateway"), result(0)];
  const last = fetchWithRetry("artifacts", () => answers.shift()!, {
    sleep: () => {},
    log: () => {},
  });
  assert.equal(last.status, 0);
  assert.equal(answers.length, 0);
});

void test("a final answer such as a missing log is not retried", () => {
  let calls = 0;
  const last = fetchWithRetry(
    "logs",
    () => {
      calls += 1;
      return result(1, "gh: Not Found (HTTP 404)");
    },
    { sleep: () => assert.fail("no retry"), log: () => {} },
  );
  assert.equal(calls, 1);
  assert.equal(last.status, 1);
});

void test("artifacts within the expiry margin are reported nearest first", () => {
  const now = new Date("2026-12-09T12:00:00Z");
  const check = checkExpiry(
    [
      { label: "far", expiresAt: "2027-03-09T09:59:11Z" },
      { label: "boundary", expiresAt: "2026-12-23T12:00:00Z" },
      { label: "near", expiresAt: "2026-12-15T00:00:00Z" },
      { label: "outside", expiresAt: "2026-12-23T12:00:01Z" },
    ],
    now,
    14,
  );
  assert.equal(check.nearest?.label, "near");
  assert.equal(check.daysLeft, 5);
  assert.deepEqual(
    check.expiring.map(({ label }) => label),
    ["near", "boundary"],
  );
  assert.deepEqual(checkExpiry([], now), { nearest: null, daysLeft: null, expiring: [] });
  assert.throws(() => checkExpiry([{ label: "bad", expiresAt: "never" }], now), /no expiry date/u);
});

void test("the job summary lists bindings, receipts, the nearest expiry and every problem", () => {
  const receipt = {
    workflow: ".github/workflows/check.yml",
    runId: 1,
    runAttempt: 1,
    job: "PR source checks / Native runtime (canon)",
    artifact: "test-cases-native-canon-1",
    expiresAt: "2027-03-09T09:59:11Z",
  };
  const summary = renderBindingSummary(
    {
      owners: 8,
      bindings: [
        {
          obligations: ["generics", "slots"],
          candidateSource: "c".repeat(40),
          receipts: [receipt],
        },
        {
          obligations: ["v-model"],
          candidateSource: "c".repeat(40),
          receipts: [receipt, { ...receipt, artifact: "gone", expiresAt: null }],
        },
      ],
      expiry: checkExpiry(
        [{ label: "check.yml#1/1 test-cases-native-canon-1", expiresAt: receipt.expiresAt }],
        new Date("2026-12-09T00:00:00Z"),
      ),
      marginDays: 14,
      failures: ["check.yml#1/1 gone: artifact is missing"],
    },
    "owner/repo",
  );
  assert.match(summary, /\*\*Failed\*\* with 1 problem/u);
  assert.match(summary, /Owner issues: 8 open/u);
  assert.match(summary, /Bindings: 2 \(3 obligations\), receipts: 3/u);
  assert.match(summary, /Nearest artifact expiry: 2027-03-09 \(90 days left\)/u);
  assert.match(summary, /- check\.yml#1\/1 gone: artifact is missing/u);
  assert.match(summary, /\| generics, slots \| `cccccccccc` \| 1 \|/u);
  assert.equal(summary.match(/test-cases-native-canon-1` \| 2027-03-09/gu)?.length, 1);
  assert.match(summary, /`gone` \| missing \|/u);
  assert.match(summary, /actions\/runs\/1\/attempts\/1/u);
});

void test("the performance binding replays summaries and rejects incomplete or mismatched pairs", async () => {
  const { verifyMapperPerformance } =
    await import("../../tools/support/compat/v1/content-mapper-performance.ts");
  const { summarizeEdits } =
    await import("../../tools/benchmarks/scripts/content-mapper-pair-edits.ts");
  const { summarizeCell, balancedOrders } =
    await import("../../tools/benchmarks/scripts/content-mapper-pair-report.ts");
  const builds = ["base", "head"];
  const scales = [1000, 5000, 20000];
  const runs = 3;
  const samples = (
    ["cold", "warm", "no-op", "leaf-edit", "dependency-edit", "repair"] as const
  ).flatMap((phase, i) =>
    Array.from({ length: i < 2 ? 1 : i === 5 ? 40 : 20 }, () => ({ phase, ms: i + 1 })),
  );
  const sessions = Array.from({ length: runs }, (_, i) => balancedOrders(builds, i))
    .flat(2)
    .map((build) => ({ build, sha256: "a".repeat(64), peakRssKiB: 1024, samples }));
  const pair = scales.map((sfcs) =>
    summarizeCell({
      label: "linux-ext4",
      sfcs,
      serialFiles: 300,
      replicates: runs,
      builds,
      bursts: new Map(
        builds.map((id) => [
          id,
          sessions
            .slice(0, 6)
            .map(() => ({ outputSha: "one", outputBytes: 1024, wallMs: 1, peakMiB: 1 })),
        ]),
      ),
      serials: new Map(
        builds.map((id) => [
          id,
          sessions
            .slice(0, 6)
            .map(() => ({ outputSha: "two", latencies: Array.from({ length: 300 }, () => 1) })),
        ]),
      ),
      allowOutputChange: false,
    }),
  );
  const edits = {
    runs,
    binaries: { base: "b".repeat(64), head: "c".repeat(64) },
    results: scales.map((sfcs) => ({ sfcs, sessions, summary: summarizeEdits(sessions, runs) })),
  };
  verifyMapperPerformance(pair, edits);
  assert.throws(() => verifyMapperPerformance(pair.slice(1), edits), /burst scales/);
  assert.throws(
    () => verifyMapperPerformance(pair, { ...edits, results: edits.results.slice(1) }),
    /edit scales/,
  );
  assert.throws(
    () =>
      verifyMapperPerformance(
        pair.map((cell) => ({ ...cell, outputsIdentical: false })),
        edits,
      ),
    /packet drift/,
  );
  const missing = structuredClone(edits);
  missing.results[1]!.sessions[0]!.peakRssKiB = 0;
  assert.throws(() => verifyMapperPerformance(pair, missing), /peak RSS/);
  const stale = structuredClone(edits);
  stale.results[2]!.summary[0]!.p95 += 1;
  assert.throws(() => verifyMapperPerformance(pair, stale), /summary disagrees/);
  const drift = structuredClone(edits);
  drift.results[0]!.sessions[1]!.sha256 = "f".repeat(64);
  assert.throws(() => verifyMapperPerformance(pair, drift), /bytes differ/);
});
