import assert from "node:assert/strict";
import { test } from "node:test";
import { parse } from "yaml";
import { readAutomationPrograms } from "./support/automation-source.ts";
import { checkWorkflowJobSources, readRepoFile } from "./support/github-workflows.ts";
import { restoreRetirementFullJobs } from "./support/full-qualification-history.ts";

test("live full source helper rejects altered caller flags and input defaults", () => {
  const caller = readAutomationPrograms(".github/workflows/check.yml");
  const callee = readAutomationPrograms(".github/workflows/full-qualification.yml");
  assert.ok(checkWorkflowJobSources(caller, callee).includes(" || inputs.retirement-full"));
  const binding = "retirement-full: ${{ needs.iteration-plan.outputs.retirement-full == 'true' }}";
  assert.ok(caller.includes(binding));
  assert.throws(() =>
    checkWorkflowJobSources(caller.replace(binding, "retirement-full: false"), callee),
  );
  const flag = "retirement-full:\n        type: boolean\n        default: false";
  const raw = readRepoFile(".github/workflows/full-qualification.yml");
  assert.ok(raw.includes(flag));
  assert.throws(() =>
    checkWorkflowJobSources(caller, raw.replace(flag, flag.replace("false", "true"))),
  );
});

test("historical full recipe reversal rejects missing or changed retirement bindings", () => {
  const full = parse(readAutomationPrograms(".github/workflows/full-qualification.yml"));
  const missing = structuredClone(full.jobs);
  missing["full-rust-workspace"].if = missing["full-rust-workspace"].if.replace(
    " || inputs.retirement-full",
    "",
  );
  assert.throws(() => restoreRetirementFullJobs(missing), assert.AssertionError);
  for (const id of ["nuxt-module-qualification", "rust-native-differential"]) {
    const changed = structuredClone(full.jobs);
    const binding =
      id === "nuxt-module-qualification"
        ? changed[id]
        : changed[id].steps.find(
            (step: { uses?: string }) =>
              step.uses === "./.github/actions/test-rust-workspace-differential",
          );
    binding.with["retirement-full"] = "false";
    assert.throws(() => restoreRetirementFullJobs(changed), assert.AssertionError);
  }
  for (const id of ["nuxt-module-qualification", "full-source-cli", "test-scripts"]) {
    const changed = structuredClone(full.jobs);
    const binding =
      id === "test-scripts"
        ? changed[id].steps.find(
            (step: { uses?: string }) => step.uses === "./.github/actions/test-full-tooling",
          )
        : changed[id];
    binding.with["qualification-namespace"] = "";
    assert.throws(() => restoreRetirementFullJobs(changed), assert.AssertionError);
  }
});
