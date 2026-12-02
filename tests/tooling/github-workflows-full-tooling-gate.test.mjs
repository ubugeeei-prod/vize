import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { parse } from "yaml";
import { checkWorkflowJobSources } from "./support/github-workflows.ts";
import {
  planToolingTests,
  toolingTestFiles,
} from "../../tools/support/compat/github/plan-tooling-tests.mjs";
import { toolingTestCommand } from "../../tools/support/compat/github/run-tooling-tests.mjs";
import {
  MAX_TOOLING_SHARDS,
  toolingShardMatrix,
} from "../../tools/support/compat/github/tooling-test-shards.ts";
import { aggregateNeedsResults } from "../../tools/support/compat/github/require-needs-success.ts";

const root = new URL("../../", import.meta.url);
const read = (file) => readFileSync(new URL(file, root), "utf8");
const yaml = (file) =>
  parse(
    file === ".github/workflows/check.yml"
      ? checkWorkflowJobSources(read(file), read(".github/workflows/full-qualification.yml"))
      : read(file),
  );
const fullCondition =
  "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' || inputs.retirement-full }}";
const alwaysFullCondition = fullCondition
  .replace("${{ ", "${{ always() && (")
  .replace(" }}", ") }}");
const planCommand =
  'node tools/support/compat/github/plan-tooling-tests.mjs 0000000000000000000000000000000000000000 "$GITHUB_SHA" --tier merge --output "$RUNNER_TEMP/tooling-plan.json"';

void test("one planner owns the exhaustive matrix that every full worker regenerates", () => {
  const jobs = yaml(".github/workflows/check.yml").jobs;
  assert.equal(jobs["tooling-plan"].if, fullCondition);
  assert.equal(jobs["tooling-plan"].uses, "./.github/workflows/full-tooling-plan.yml");
  const workflow = yaml(".github/workflows/full-tooling-plan.yml");
  assert.deepEqual(workflow.on.workflow_call.outputs, {
    matrix: { value: "${{ jobs.plan.outputs.matrix }}" },
  });
  const plan = workflow.jobs.plan;
  assert.equal(plan["timeout-minutes"], 5);
  assert.deepEqual(plan.outputs, { matrix: "${{ steps.plan.outputs.tooling-matrix }}" });
  assert.equal(plan.steps.at(-1).id, "plan");
  assert.equal(plan.steps.at(-1).run, `${planCommand} --github-output`);
  const worker = yaml(".github/actions/test-full-tooling/action.yml").runs.steps.find((step) =>
    step.run?.includes("plan-tooling-tests.mjs"),
  );
  assert.equal(worker.run, planCommand);
});

void test("the planned matrix partitions the complete inventory and refuses any other shape", () => {
  const files = toolingTestFiles();
  const full = planToolingTests([], { tier: "merge" });
  const { include } = toolingShardMatrix(full);
  const total = include.length;
  assert.ok(total > 1 && total <= MAX_TOOLING_SHARDS);
  assert.deepEqual(
    include.map(({ index, total }) => ({ index, total })),
    Array.from({ length: total }, (_, index) => ({ index: index + 1, total })),
  );
  const union = include.flatMap(({ index }) =>
    toolingTestCommand(full, files, `${index}/${total}`).slice(2),
  );
  assert.deepEqual([...union].sort(), [...files].sort());
  for (const shard of [`1/${total + 1}`, `${total + 1}/${total}`, `0/${total}`, String(total)])
    assert.throws(() => toolingTestCommand(full, files, shard));
});

// Evaluate the actual status expressions, including GitHub's implicit success()
// rule. A condition without a status function must not hide a prior failure.
function enabled(
  condition,
  {
    event = "schedule",
    cancelled = false,
    prior = "success",
    shard = "1",
    retirementFull = false,
    composite = false,
  } = {},
) {
  const expression = /^\$\{\{ (.*) \}\}$/.exec(condition)?.[1];
  assert.ok(expression, `expected an Actions expression: ${condition}`);
  const explicitStatus = /\b(?:always|cancelled|failure|success)\(/.test(expression);
  if (!explicitStatus && prior !== "success") return false;
  const javascript = expression.replace(
    /\.([\w]+-[\w-]+)/g,
    (_, key) => `[${JSON.stringify(key)}]`,
  );
  return runInNewContext(javascript, {
    github: { event_name: event },
    inputs: { shard, "retirement-full": composite ? String(retirementFull) : retirementFull },
    needs: { "iteration-plan": { outputs: { "retirement-full": String(retirementFull) } } },
    always: () => true,
    cancelled: () => cancelled,
    success: () => prior === "success",
    failure: () => prior === "failure",
  });
}

void test("full workers accept failed producers but never start after cancellation", () => {
  const condition = yaml(".github/workflows/check.yml").jobs["test-scripts"].if;
  for (const event of ["schedule", "workflow_dispatch", "pull_request", "merge_group", "push"])
    for (const prior of ["success", "failure", "skipped"])
      for (const cancelled of [false, true])
        for (const retirementFull of [false, true])
          assert.equal(
            enabled(condition, { event, prior, cancelled, retirementFull }),
            !cancelled && (retirementFull || ["schedule", "workflow_dispatch"].includes(event)),
            JSON.stringify({ event, prior, cancelled, retirementFull }),
          );
});

void test("the full native tail adds fresh SSR only for an explicitly qualified retirement queue", () => {
  const action = yaml(".github/actions/test-rust-workspace-differential/action.yml");
  assert.equal(action.inputs["retirement-full"].default, "false");
  const ssr = action.runs.steps.find((step) => step.uses === "./.github/actions/test-native-ssr");
  assert.equal(
    ssr.if,
    "${{ github.event_name != 'merge_group' || inputs.retirement-full == 'true' }}",
  );
  for (const event of ["schedule", "workflow_dispatch", "pull_request", "merge_group", "push"])
    for (const retirementFull of [false, true])
      for (const prior of ["success", "failure", "skipped"])
        assert.equal(
          enabled(ssr.if, { event, retirementFull, prior, composite: true }),
          prior === "success" && (event !== "merge_group" || retirementFull),
        );
});

void test("independent native and package execution stops on cancellation without hiding failures", () => {
  const worker = yaml(".github/actions/test-full-tooling/action.yml").runs.steps;
  const independent = worker.filter(
    (step) =>
      !step.uses?.startsWith("actions/upload-artifact@") &&
      /inputs\.shard/.test(step.if ?? "") &&
      /(?:always|cancelled)\(/.test(step.if ?? ""),
  );
  assert.equal(independent.length, 4, "retain every independent capture and plugin preparation");
  for (const step of independent)
    for (const shard of ["1", "2"])
      for (const prior of ["success", "failure", "skipped"])
        for (const cancelled of [false, true]) {
          const selected =
            step.name === "Prepare the pinned plugin isolation runtime for other workers"
              ? shard !== "1"
              : shard === "1";
          assert.equal(
            enabled(step.if, { shard, prior, cancelled }),
            !cancelled && selected,
            step.name,
          );
        }

  const js = ["full-js-package-tests", "full-js-original-project"].map((name) =>
    yaml(".github/workflows/check.yml").jobs[name].steps.find(
      (step) => step.uses === "./.github/actions/test-js-packages-with-history",
    ),
  );
  const execution = [...js];
  for (const name of [
    "test-native-js-setup",
    "test-native-selected-sfc-dom",
    "test-native-attribute-values-7502",
    "test-native-historical-sfc-documents",
  ])
    execution.push(
      ...yaml(`.github/actions/${name}/action.yml`).runs.steps.filter(
        (step) => step.if && !step.uses?.startsWith("actions/upload-artifact@"),
      ),
    );
  assert.equal(execution.length, 14);
  assert.equal(
    execution.filter(
      (step) =>
        step.name === "Capture genuine original input Models with actual DOM events and IME",
    ).length,
    1,
  );
  assert.equal(
    execution.filter(
      (step) => step.name === "Capture genuine original root If components in both explicit modes",
    ).length,
    1,
  );
  assert.equal(
    execution.filter(
      (step) => step.name === "Capture genuine root If setup-binding text in both explicit modes",
    ).length,
    1,
  );
  assert.equal(
    execution.filter(
      (step) =>
        step.name === "Capture genuine adjacent root If Else components in both explicit modes",
    ).length,
    1,
  );
  assert.equal(
    execution.filter(
      (step) =>
        step.name === "Capture genuine adjacent root If Else setup text in both explicit modes",
    ).length,
    1,
  );
  assert.equal(
    execution.filter(
      (step) =>
        step.name ===
        "Capture genuine paired original literal and setup text in both explicit modes",
    ).length,
    1,
  );
  for (const step of execution)
    for (const prior of ["success", "failure", "skipped"])
      for (const cancelled of [false, true])
        assert.equal(enabled(step.if, { prior, cancelled }), !cancelled, step.name);
});

void test("failure uploads and strict full aggregators retain cancellation evidence", () => {
  for (const name of [
    "test-full-tooling",
    "test-native-selected-sfc-dom",
    "test-native-attribute-values-7502",
    "test-native-vue1-text-document",
    "test-native-vue2-text-document",
    "test-native-vue2-scriptless-sfc",
  ]) {
    const uploads = yaml(`.github/actions/${name}/action.yml`).runs.steps.filter(
      (step) =>
        step.uses?.startsWith("actions/upload-artifact@") ||
        step.uses === "./.github/actions/upload-formatter-api-corpus-evidence",
    );
    assert.ok(uploads.length > 0, name);
    for (const upload of uploads) {
      assert.match(upload.if, /always\(\)/, name);
      assert.doesNotMatch(upload.if, /cancelled\(\)/, name);
    }
  }
  const jobs = yaml(".github/workflows/check.yml").jobs;
  for (const name of ["test-scripts-gate", "full-js-report"]) {
    const job = jobs[name];
    assert.equal(
      job.if,
      name === "full-js-report"
        ? alwaysFullCondition.replace(
            "inputs.retirement-full",
            "needs.iteration-plan.outputs.retirement-full == 'true'",
          )
        : alwaysFullCondition,
    );
    assert.equal(enabled(job.if, { cancelled: true, prior: "failure" }), true);
    const green = Object.fromEntries(
      job.needs.map((dependency) => [dependency, { result: "success" }]),
    );
    assert.equal(aggregateNeedsResults(green).exitCode, 0);
    for (const dependency of job.needs) {
      for (const result of ["failure", "cancelled", "skipped"])
        assert.equal(aggregateNeedsResults({ ...green, [dependency]: { result } }).exitCode, 1);
      assert.throws(
        () => aggregateNeedsResults({ ...green, [dependency]: {} }),
        /reported no result/,
      );
    }
  }
});
