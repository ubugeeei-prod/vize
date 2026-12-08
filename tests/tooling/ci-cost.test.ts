import assert from "node:assert/strict";
import { test } from "node:test";

import { jobFamily, renderCost, summarizeCost, type Job } from "../../tools/support/ci/ci-cost.ts";

const start = Date.UTC(2026, 11, 4, 12);
const at = (minutes: number) => new Date(start + minutes * 60_000).toISOString();

function job(name: string, runner: string, queued: number, ran: number): Job {
  return {
    name,
    conclusion: "success",
    labels: [runner],
    createdAt: at(0),
    startedAt: at(queued),
    completedAt: at(queued + ran),
  };
}

test("matrix rows of one job are one family", () => {
  assert.equal(
    jobFamily("PR source checks / Rust tests (Type checker)"),
    "PR source checks / Rust tests",
  );
  assert.equal(jobFamily("Affected tooling (lint + 56 files) (2)"), "Affected tooling");
  assert.equal(jobFamily("fmt-rust"), "fmt-rust");
});

test("cost is averaged per run and ordered by minutes, ignoring jobs that never ran", () => {
  const report = summarizeCost([
    [
      job("Rust tests (Compiler)", "big", 1, 4),
      job("Rust tests (Type checker)", "big", 3, 6),
      job("plan", "hosted", 0, 1),
      { ...job("docs", "big", 0, 9), conclusion: "skipped" },
      { ...job("queued forever", "big", 0, 9), startedAt: null, completedAt: null },
    ],
    [job("Rust tests (Compiler)", "big", 5, 2), job("plan", "hosted", 0, 1)],
  ]);
  assert.equal(report.runs, 2);
  assert.equal(report.jobsPerRun, 2.5);
  assert.equal(report.minutesPerRun, 7);
  assert.deepEqual(
    report.families.map((family) => [family.key, family.jobsPerRun, family.minutesPerRun]),
    [
      ["Rust tests", 1.5, 6],
      ["plan", 1, 1],
    ],
  );
  const [big, hosted] = report.runners;
  assert.deepEqual(
    [big!.key, big!.queue, big!.duration],
    ["big", { p50: 3, p90: 5, max: 5 }, { p50: 4, p90: 6, max: 6 }],
  );
  assert.deepEqual([hosted!.key, hosted!.queue.max], ["hosted", 0]);
});

test("a start reported before creation is not negative queue time", () => {
  const early = { ...job("requeued", "big", 0, 2), createdAt: at(1) };
  assert.equal(summarizeCost([[early]]).runners[0]!.queue.max, 0);
});

test("the rendered report names the sample and folds the long tail", () => {
  const report = summarizeCost([
    [job("a (1)", "big", 0, 5), job("b | c", "big", 0, 3), job("d", "hosted", 0, 1)],
  ]);
  const text = renderCost(report, "check.yml, pull_request", 2);
  assert.match(text, /## check\.yml, pull_request/u);
  assert.match(text, /1 runs sampled: 3\.0 executed jobs and 9\.0 runner-minutes per run/u);
  assert.match(text, /\| b \\\| c \| 1\.0 \| 3\.0 \|/u);
  assert.match(text, /1 smaller families add 1\.0 minutes per run/u);
  assert.equal(summarizeCost([]).minutesPerRun, 0);
});
