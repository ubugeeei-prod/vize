import { readAutomationPrograms } from "./support/automation-source.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { compileFunction } from "node:vm";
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
  // #14848 group gate; the step keeps the original implicit `success()` condition.
  for (const group of ["all", "snapshots", "vue-projects", "cli-diagnostics", "beta-editor"])
    for (const state of ["success", "failure", "cancelled"] as const)
      assert.equal(
        enabled(step, group, state),
        state === "success" && (group === "all" || group === "cli-diagnostics"),
        `${group}/${state}`,
      );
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
  for (const group of ["all", "cli-diagnostics"]) {
    const preserves = action.runs.steps.filter(
      (candidate) =>
        candidate.name === "Preserve actual native inputs and responses" &&
        enabled(candidate, group, "success"),
    );
    assert.equal(preserves.length, 1, group);
    for (const state of ["failure", "cancelled"] as const)
      assert.equal(enabled(preserves[0]!, group, state), true, `${group}/${state}`);
    assert.ok(preserves[0]!.with?.path.includes("${{ runner.temp }}/native-snapshot-source"));
  }
});

/** Evaluates a step's `if:` for an action group and job status, as GitHub would. */
function enabled(step: Step, group: string, state: "success" | "failure" | "cancelled"): boolean {
  const condition = step.if ?? "success()";
  if (!/\b(always|success|failure|cancelled)\(\)/u.test(condition) && state !== "success")
    return false;
  const expression = condition
    .replace(/^\$\{\{\s*|\s*\}\}$/gu, "")
    .replaceAll("always()", "true")
    .replaceAll("success()", String(state === "success"))
    .replaceAll("failure()", String(state === "failure"))
    .replaceAll("cancelled()", String(state === "cancelled"));
  return Boolean(compileFunction("return (" + expression + ");", ["inputs"])({ group }));
}
