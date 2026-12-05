import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { parse } from "yaml";
import { context, evaluate } from "./support/frontend-runner-context.ts";

type Job = {
  "runs-on"?: string;
  steps?: { uses?: string; with?: Record<string, unknown> }[];
};

test("iteration JS checks run hosted while full native checks retain validation capacity", () => {
  const live = parse(
    fs.readFileSync(new URL("../../.github/workflows/check.yml", import.meta.url), "utf8"),
  ) as { jobs: Record<string, Job> };
  const runner = live.jobs["check-js"]?.["runs-on"];
  assert.ok(runner);
  const nativeSetup = live.jobs["check-js"].steps?.find(
    (step) => step.uses === "./.github/actions/setup-js-check-runtime",
  )?.with?.full;
  assert.ok(typeof nativeSetup === "string");
  for (const event of ["pull_request", "merge_group", "push", "schedule", "workflow_dispatch"]) {
    const full = event === "schedule" || event === "workflow_dispatch";
    for (const dependencies of ["true", "false"]) {
      const input = context(event, dependencies, false);
      assert.equal(
        evaluate(runner, input),
        full ? "blacksmith-16vcpu-ubuntu-2404" : "ubuntu-24.04",
      );
      assert.equal(evaluate(nativeSetup, input), full);
    }
  }
});
