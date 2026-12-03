import { verifyObserverDeadlineStep } from "../tests/tooling/support/workflow-stage.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ratio, describe, decide, compare } from "./statistics.ts";
import { plan, pins, normalizeLintOutput, requireSameSourceImages } from "./run.ts";
import {
  controlledPins,
  bakedAllocatorStamp,
} from "../tools/benchmarks/scripts/pr-performance-controlled-builds.ts";
const copies = (n: number, d: number, count = 31) =>
  Array.from({ length: count }, () => ratio(n, d));
test("frozen31 blocks admit exactly114 unique calls with balanced role order", () => {
  assert.equal(plan.blocks.length, 31);
  assert.equal(plan.warmups.length, 2);
  assert.equal(plan.rss.length, 5);
  assert.equal(31 * 3 + 2 * 3 + 5 * 3, 114);
  for (const order of [...plan.blocks, ...plan.warmups, ...plan.rss])
    assert.deepEqual([...order].sort(), ["base", "control", "head"]);
  for (const role of ["base", "control", "head"] as const) {
    const positions = [0, 0, 0];
    for (const order of plan.blocks) positions[order.indexOf(role)]!++;
    assert.ok(Math.max(...positions) - Math.min(...positions) <= 1);
  }
  for (const [a, b] of [
    ["base", "control"],
    ["base", "head"],
    ["control", "head"],
  ]) {
    const before = plan.blocks.filter(
      (x) => x.indexOf(a as "base") < x.indexOf(b as "base"),
    ).length;
    assert.equal(Math.abs(before - (31 - before)), 1);
  }
});
test("A1/A2 byte identity refuses before product admission while B may differ", () => {
  requireSameSourceImages(Buffer.from("normal A"), Buffer.from("normal A"));
  assert.throws(() => requireSameSourceImages(Buffer.from("normal A"), Buffer.from("normal B")));
  assert.throws(() => requireSameSourceImages(Buffer.alloc(0), Buffer.alloc(0)));
});
test("controlled source pins and allocator timestamp bind actual221 rather than oldec", () => {
  controlledPins(plan.base, plan.head, pins);
  assert.throws(() => controlledPins("ec062b5343ba8ce917b3c621124f6516ae05a0cb", plan.head, pins));
  assert.equal(
    bakedAllocatorStamp(Buffer.from("Dec  3 2026\0 19:24:17\0"), pins).epoch,
    "1796325857",
  );
  assert.throws(() => bakedAllocatorStamp(Buffer.from("Dec  3 2026\0 15:30:00\0"), pins));
});
test("complete output normalization removes only the one final duration and preserves ANSI", () => {
  const a = "\u001b[31m100 errors in 1004 files\u001b[0m\nLinted 1004 files in 427.3236ms\n";
  assert.equal(normalizeLintOutput(a), a.replace("427.3236ms", "<duration>"));
  for (const x of [
    a + "tail",
    a + a,
    a.replace("1004 files in", "1000 files in"),
    a.replace("427.3236ms", "NaNms"),
  ])
    assert.throws(() => normalizeLintOutput(x));
});
test("median and conservative31-rank interval retain ties and exact endpoints", () => {
  const values = Array.from({ length: 31 }, (_, i) => ratio(31 - i, 1));
  const x = describe(values);
  assert.deepEqual(x.lower, ratio(10, 1));
  assert.deepEqual(x.median, ratio(16, 1));
  assert.deepEqual(x.upper, ratio(22, 1));
  assert.deepEqual(describe(copies(1, 1)).median, ratio(1, 1));
  for (const n of [0, 30, 32]) assert.throws(() => describe(copies(1, 1, n)));
});
test("frozen bounds are inclusive and a supported slowdown never borrows the5percent ceiling", () => {
  const boundaryAB = [...copies(1, 1, 10), ...copies(105, 100, 21)];
  assert.equal(decide(copies(98, 100), boundaryAB, copies(105, 100, 5)).status, "PASS");
  assert.equal(decide(copies(102, 100), boundaryAB, copies(105, 100, 5)).status, "PASS");
  assert.equal(decide(copies(1, 1), copies(103, 100), copies(1, 1, 5)).status, "HOLD");
  for (const [aa, ab, rss] of [
    [copies(97, 100), copies(1, 1), copies(1, 1, 5)],
    [copies(103, 100), copies(1, 1), copies(1, 1, 5)],
    [copies(1, 1), [...copies(1, 1, 10), ...copies(106, 100, 21)], copies(1, 1, 5)],
    [copies(1, 1), copies(1, 1), copies(106, 100, 5)],
  ])
    assert.equal(decide(aa!, ab!, rss!).status, "HOLD");
});
test("rational thresholds refuse a value strictly above1.05 even at floating precision edges", () => {
  const over = ratio(1050000000000001, 1000000000000000);
  assert.equal(compare(over, [105n, 100n]), 1);
  assert.equal(
    decide(
      copies(1, 1),
      [...copies(1, 1, 10), ...Array.from({ length: 21 }, () => over)],
      copies(1, 1, 5),
    ).status,
    "HOLD",
  );
  for (const bad of [0, -1, NaN, Infinity, 0.5]) assert.throws(() => ratio(bad, 1));
});
test("statistical rank coverage is exact marginal >=95 with no joint guarantee", () => {
  let c = 1n,
    sum = 0n;
  for (let k = 0n; k <= 9n; k++) {
    if (k) c = (c * (32n - k)) / k;
    sum += c;
  }
  assert.equal(sum, 31621024n);
  assert.equal(2n ** 31n - 2n * sum, 2084241600n);
  assert.ok((2n ** 31n - 2n * sum) * 100n >= 95n * 2n ** 31n);
});
test("old full-output authority retains all14 original payload identities", () => {
  const p = JSON.parse(
    readFileSync(new URL("./output-authority.json", import.meta.url), "utf8"),
  ) as { rows: unknown[]; normalizedSha256: string };
  assert.equal(p.rows.length, 14);
  assert.equal(p.normalizedSha256, plan.normalizedStdoutSha256);
});

test("only the exact read-only clock prefix may precede unchanged canonical staging", () => {
  const value = {
    name: "Freeze shared work endpoint before checkout",
    run: 'echo "QUIET_LINT_WORK_DEADLINE_MS=$(( $(date +%s) * 1000 + 45 * 60 * 1000 ))" >> "$GITHUB_ENV"',
  };
  verifyObserverDeadlineStep("pr-performance-observation", value);
  for (const bad of [
    { ...value, run: value.run.replace("45", "46") },
    { ...value, uses: "arbitrary/action" },
    { ...value, run: value.run + "; true" },
  ])
    assert.throws(() => verifyObserverDeadlineStep("pr-performance-observation", bad));
  assert.throws(() => verifyObserverDeadlineStep("release", value));
});
