import assert from "node:assert/strict";

type CoverageJob = { steps?: Array<{ name?: string; run?: string }> };

/** Invert only the authenticated cache flag before complete historical job checks. */
export function beforeCoverageCacheBypass<T extends object>(job: T, mode: "source" | "branch"): T {
  const original = structuredClone(job) as T & CoverageJob;
  assert.ok(original.steps);
  const name = mode === "source" ? "Source coverage report" : "Branch coverage report";
  const suffix = mode === "branch" ? ":branch" : "";
  const reports = original.steps.filter((step) => step.name === name);
  assert.equal(reports.length, 1);
  assert.equal(reports[0]!.run, `vp run --no-cache --workspace-root coverage:source${suffix}`);
  reports[0]!.run = `vp run --workspace-root coverage:source${suffix}`;
  return original;
}
