import { testAndBenchmarkTasks } from "../../tools/config/vite-plus/tasks/test-benchmark.ts";
import { workspaceTaskSteps } from "../../tools/config/vite-plus/task-plan.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { parse } from "yaml";

import { checkWorkflowJobSources, readRepoFile, root } from "./support/github-workflows.ts";

test("full native workspace tests hydrate the pinned Element Plus fixture first", () => {
  const job = parse(checkWorkflowJobSources()).jobs["rust-native-differential"];
  assert.equal(
    job.if,
    "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' }}",
  );
  const fixture = "tests/_fixtures/_git/element-plus";
  const hydration = job.steps.findIndex((step: { run?: string }) =>
    step.run?.includes(`fixture-fetch.ts fetch --jobs 1 --fixtures element-plus`),
  );
  const native = job.steps.findIndex(
    (step: { uses?: string }) => step.uses === "./.github/actions/test-rust-workspace-differential",
  );
  assert.ok(hydration >= 0 && hydration < native, "hydrate in the same job before native tests");
  assert.equal(job.steps[hydration].if, undefined);
  assert.notEqual(job.steps[hydration]["continue-on-error"], true);
  const gitlink = execFileSync("git", ["ls-tree", "HEAD", fixture], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(gitlink, `160000 commit 20298a21ae54a5417955373b80130ae7c548a6bb\t${fixture}\n`);
  const oracle = readRepoFile(
    "crates",
    "vize_canon",
    "tests",
    "native_syntax_semantics",
    "element_plus.rs",
  );
  assert.match(oracle, /assert_eq!\(pin, "20298a21ae54a5417955373b80130ae7c548a6bb\\n"\)/);
});

const fixture = "tests/_fixtures/_git/element-plus";
const hydrationCommand =
  "node tools/support/compat/fixtures/fixture-fetch.ts fetch --jobs 1 --fixtures element-plus";
const check = () => parse(checkWorkflowJobSources());

function assertSourceCoverageHydration(job: {
  if?: string;
  steps: Array<{ run?: string; if?: string; "continue-on-error"?: boolean }>;
}) {
  assert.equal(
    job.if,
    "${{ github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && !(inputs.release-qualification && (startsWith(github.ref, 'refs/heads/release/v') || startsWith(github.ref, 'refs/tags/v')))) }}",
  );
  const consumer = job.steps.findIndex(
    (step) => step.run === "vp run --no-cache --workspace-root coverage:source",
  );
  const preparation = job.steps.findIndex((step) => step.run?.includes(hydrationCommand));
  assert.ok(preparation >= 0 && preparation < consumer, "hydrate this coverage runner first");
  const step = job.steps[preparation];
  assert.equal(step.if, undefined);
  assert.notEqual(step["continue-on-error"], true);
  assert.equal(step.run, `npm install --global @pkl-community/pkl@0.27.2 && ${hydrationCommand}`);
}

test("whole-workspace source coverage prepares the native fixture in its own runner", () => {
  const job = check().jobs["source-coverage"];
  assertSourceCoverageHydration(job);
  const report = job.steps.find(
    (step: { name?: string }) => step.name === "Source coverage report",
  );
  assert.equal(report.run, "vp run --no-cache --workspace-root coverage:source");
  assert.deepEqual(report.env, {
    VIZE_NATIVE_SYNTAX_CAPTURE_DIR: "${{ runner.temp }}/source-coverage-native-syntax",
  });
  assert.equal(report.if, undefined);
  assert.notEqual(report["continue-on-error"], true);
  assert.equal(job.env.VIZE_NATIVE_SYNTAX_CAPTURE_DIR, undefined);
  const packets = job.steps.find(
    (step: { name?: string }) => step.name === "Retain raw source coverage native syntax packets",
  );
  assert.ok(job.steps.indexOf(report) < job.steps.indexOf(packets));
  assert.equal(packets.if, "${{ always() }}");
  assert.equal(packets.uses, "actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a");
  assert.deepEqual(packets.with, {
    name: "source-coverage-native-syntax-${{ github.sha }}-${{ github.run_id }}-${{ github.run_attempt }}",
    path: "${{ runner.temp }}/source-coverage-native-syntax/",
    "if-no-files-found": "warn",
  });
  const source = workspaceTaskSteps(testAndBenchmarkTasks["coverage:source"]);
  const branch = workspaceTaskSteps(testAndBenchmarkTasks["coverage:source:branch"]);
  const sourceCargo = source.find((step) => step.program === "cargo")!;
  const branchCargo = branch.find((step) => step.arguments?.includes("llvm-cov"))!;
  assert.deepEqual(sourceCargo.arguments?.slice(0, 9), [
    "llvm-cov",
    "nextest",
    "--workspace",
    "--profile",
    "full",
    "--test-threads",
    "8",
    "--json",
    "--summary-only",
  ]);
  assert.deepEqual(branchCargo.arguments?.slice(0, 8), [
    "+nightly",
    "llvm-cov",
    "-p",
    "vize_carton",
    "-p",
    "vize_armature",
    "-p",
    "vize_atelier_core",
  ]);
  assert.ok(!branchCargo.arguments?.includes("--workspace"));
  assert.ok(!branchCargo.arguments?.includes("vize_canon"));
  assert.equal(
    check().jobs["branch-coverage"].steps.some((step: { run?: string }) =>
      step.run?.includes(hydrationCommand),
    ),
    false,
    "the bounded branch suite does not consume this fixture",
  );

  const before = structuredClone(job);
  before.steps = before.steps.filter(
    (step: { run?: string }) => !step.run?.includes(hydrationCommand),
  );
  assert.throws(() => assertSourceCoverageHydration(before));
  for (const alteration of [
    { if: "${{ false }}" },
    { "continue-on-error": true },
    { run: `npm install --global @pkl-community/pkl@0.27.2; ${hydrationCommand}` },
  ]) {
    const unsafe = structuredClone(job);
    Object.assign(
      unsafe.steps.find((step: { run?: string }) => step.run?.includes(hydrationCommand)),
      alteration,
    );
    assert.throws(() => assertSourceCoverageHydration(unsafe));
  }
});

test("the actual preparation delegates exact-pin recovery to fixture-fetch", () => {
  const preparation = check()
    .jobs["source-coverage"].steps.find((step: { run?: string }) =>
      step.run?.includes(hydrationCommand),
    )
    .run.split(" && ")[1];
  assert.equal(preparation, hydrationCommand);
  const behavior = readRepoFile("tests", "tooling", "fixture-fetch.test.ts");
  assert.match(behavior, /fetch materializes the pinned revision/);
  assert.match(behavior, /fetch repairs a drifted fixture checkout/);
  assert.match(behavior, /foreign fixture content is reported and never overwritten/);
});
