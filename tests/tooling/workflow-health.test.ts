import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildReport,
  previousChronic,
  renderReport,
  renderTransitions,
  scheduleHealth,
  transitions,
  type ReportContext,
  type Run,
} from "../../tools/support/ci/workflow-health.ts";

const nightly = ".github/workflows/10-nightly.yml";
let nextId = 1;

// One run per day, oldest first, so the last conclusion is the newest run.
function runs(path: string, event: string, conclusions: readonly (string | null)[]): Run[] {
  return conclusions.map((conclusion, index) => {
    const created = new Date(Date.UTC(2026, 10, 1 + index, 3)).toISOString();
    return {
      id: nextId++,
      path,
      event,
      conclusion,
      createdAt: created,
      updatedAt: new Date(Date.parse(created) + 10 * 60_000).toISOString(),
      url: `https://github.com/o/r/actions/runs/${nextId}`,
    };
  });
}

const context: ReportContext = {
  generatedAt: "2026-12-05T06:41Z",
  repository: "o/r",
  scheduleDays: 14,
  recentDays: 2,
  runUrl: undefined,
  failedJobs: new Map(),
};

test("three consecutive scheduled failures are chronic; fewer are only failing", () => {
  const state = (conclusions: readonly (string | null)[]) =>
    scheduleHealth(nightly, runs(nightly, "schedule", conclusions));
  assert.equal(state(["success", "failure", "failure", "failure"]).state, "chronic");
  assert.equal(state(["success", "failure", "failure", "failure"]).streak, 3);
  assert.equal(state(["success", "failure", "failure"]).state, "failing");
  assert.equal(state(["failure", "timed_out", "startup_failure"]).state, "chronic");
  assert.equal(state(["failure", "failure", "failure", "success"]).state, "unstable");
  assert.equal(
    state(["failure", "success", "success", "success", "success", "success"]).state,
    "healthy",
  );
});

test("cancelled and skipped runs neither break nor extend a streak", () => {
  const health = scheduleHealth(
    nightly,
    runs(nightly, "schedule", [
      "success",
      "failure",
      "cancelled",
      "failure",
      "skipped",
      "failure",
      null,
    ]),
  );
  assert.equal(health.state, "chronic");
  assert.equal(health.streak, 3);
  assert.equal(health.decided, 4);
  assert.equal(health.lastSuccess?.slice(0, 10), "2026-11-01");
});

test("the report keeps only workflow files that still exist and orders the worst first", () => {
  const renamed = ".github/workflows/nightly.yml";
  const flaky = ".github/workflows/11-flaky.yml";
  const report = buildReport({
    scheduled: [
      ...runs(renamed, "schedule", ["failure", "failure", "failure"]),
      ...runs(flaky, "schedule", ["failure", "success", "failure", "success"]),
      ...runs(nightly, "schedule", ["failure", "failure", "failure"]),
      ...runs(".github/workflows/11-quiet.yml", "schedule", ["success", "success"]),
    ],
    mainPushes: [
      ...runs(flaky, "push", ["failure", "success"]),
      ...runs(renamed, "push", ["failure"]),
      ...runs(nightly, "push", ["success"]),
    ],
    checks: [
      ...runs(".github/workflows/check.yml", "merge_group", ["success", "failure", "cancelled"]),
      ...runs(".github/workflows/check.yml", "pull_request", ["success"]),
    ],
    workflowFiles: new Set([nightly, flaky, ".github/workflows/11-quiet.yml"]),
  });
  assert.deepEqual(
    report.schedules.map((health) => [health.path, health.state]),
    [
      [nightly, "chronic"],
      [flaky, "unstable"],
      [".github/workflows/11-quiet.yml", "healthy"],
    ],
  );
  assert.deepEqual(
    report.main.map((health) => [
      health.path,
      health.failures,
      health.decided,
      health.latestFailed,
    ]),
    [[flaky, 1, 2, false]],
  );
  assert.deepEqual(report.queue[0], {
    event: "merge_group",
    success: 1,
    failure: 1,
    cancelled: 1,
    p50: 10,
    p90: 10,
  });
});

test("the rendered state round-trips and reports only transitions", () => {
  const quiet = ".github/workflows/11-quiet.yml";
  const report = buildReport({
    scheduled: [
      ...runs(nightly, "schedule", ["failure", "failure", "failure"]),
      ...runs(quiet, "schedule", ["success"]),
    ],
    mainPushes: [],
    checks: [],
    workflowFiles: new Set([nightly, quiet]),
  });
  const failure = report.schedules[0]!.latestFailure!;
  const body = renderReport(report, {
    ...context,
    failedJobs: new Map([[failure.id, ["build: Compile"]]]),
  });
  assert.deepEqual(previousChronic(body), [nightly]);
  assert.match(body, /1 of 2 scheduled workflows are not healthy/u);
  assert.match(body, /\| chronic \| 3 \| 3 \/ 3 \| none in window \|/u);
  assert.match(body, /`build: Compile`/u);
  assert.match(body, /No workflow failed on a push to main/u);

  assert.deepEqual(transitions(report, [nightly]), { broken: [], recovered: [] });
  assert.equal(renderTransitions(transitions(report, [nightly]), context), undefined);
  const change = transitions(report, [quiet]);
  assert.deepEqual(change, { broken: [nightly], recovered: [quiet] });
  const comment = renderTransitions(change, context);
  assert.match(comment ?? "", /Now chronic .*10-nightly\.yml/u);
  assert.match(comment ?? "", /Recovered: .*11-quiet\.yml/u);
});

test("a body without readable state lists nothing as previously chronic", () => {
  assert.deepEqual(previousChronic("no marker"), []);
  assert.deepEqual(previousChronic('<!-- workflow-health-state [1,"a.yml"] -->'), ["a.yml"]);
});
