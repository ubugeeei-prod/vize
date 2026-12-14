import { readAutomationPrograms } from "./support/automation-source.ts";
import { nativeCanonStepEnabled as enabled } from "./support/native-canon-step-condition.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { parse } from "yaml";

type Step = {
  name?: string;
  if?: string;
  run?: string;
  env?: Record<string, string>;
  uses?: string;
  with?: Record<string, string>;
  "continue-on-error"?: boolean;
};

void test("message profiling executes the exact required native test before merge", () => {
  const action: { runs: { steps: Step[] } } = parse(
    readAutomationPrograms(".github", "actions", "test-native-canon", "action.yml"),
  );
  const steps = action.runs.steps.filter(
    (step) => step.name === "Test complete native diagnostic profiling and source repair",
  );
  assert.equal(steps.length, 1);
  const step = steps[0];
  assert.ok(step);
  for (const group of [
    "all",
    "snapshots",
    "vue-projects",
    "cli-diagnostics",
    "beta-editor",
    "unknown",
  ])
    for (const state of ["success", "failure", "cancelled"]) {
      const expected = (group === "all" || group === "cli-diagnostics") && state === "success";
      assert.equal(enabled(step, group, state), expected, `${group}/${state}`);
      assert.equal(
        enabled({ ...step, if: step.if?.replace(/\s*(==|!=|&&|\|\|)\s*/gu, "$1") }, group, state),
        expected,
        `${group}/${state}/compact`,
      );
    }
  assert.equal(step["continue-on-error"], undefined);
  assert.deepEqual(step.env, {
    VIZE_TEST_REQUIRE_TSGO: "1",
    VIZE_MESSAGE_PROFILE_CAPTURE_DIR: "${{ runner.temp }}/native-snapshot-source/message-profile",
  });
  assert.equal(
    step.run,
    [
      "set -euo pipefail",
      "unset VIZE_TEST_DISABLE_TSGO",
      "cargo test --locked --profile ci -p vize --test integration -- check_message_profile_cli::real_check_message_profile_preserves_complete_native_packets_and_repair --exact --nocapture",
      "",
    ].join("\n"),
  );
  for (const group of ["all", "cli-diagnostics"])
    for (const state of ["success", "failure", "cancelled"]) {
      const preserves = action.runs.steps.filter(
        (candidate) =>
          candidate.name === "Preserve actual native inputs and responses" &&
          enabled(candidate, group, state),
      );
      assert.equal(preserves.length, 1, `${group}/${state}`);
      assert.ok(preserves[0].with?.path.includes("${{ runner.temp }}/native-snapshot-source"));
    }
});
