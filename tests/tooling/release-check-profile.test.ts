import { restoreCiLibraryPaths, restoreCiLibraryValue } from "./support/ci-library-paths.ts";
import { restoreRoleNames } from "./support/role-names.ts";
import { automationShellPath } from "./support/automation-source.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import { parse } from "yaml";
import {
  normalizePortabilityRun,
  portabilityRun,
  portabilityRunBeforeL4,
  portabilityStep,
} from "./support/davinci-portability.ts";
import {
  checkWorkflowJobSources,
  readRepoFile,
  restorePinnedWildAction,
  restoreVpVersionPin,
} from "./support/github-workflows.ts";

type Step = { name?: string; uses?: string; run?: string; if?: string; env?: object };
type Job = {
  if?: string;
  needs?: string[];
  env?: object;
  steps: Step[];
  strategy?: { matrix?: { crate?: string[] } };
};
const workflow = parse(checkWorkflowJobSources()) as {
  jobs: Record<string, Job>;
};
const jobs = workflow.jobs;
const producers = [
  "rust-clippy-portability",
  "rust-davinci-allocations",
  "rust-native-differential",
];

function condition(expression: string | undefined, event: string, ref: string, profile: boolean) {
  if (!expression) return true;
  assert.ok(expression.startsWith("${{") && expression.endsWith("}}"));
  // These expressions use the common Boolean/property/function subset of Actions.
  // Hyphenated Actions property names need bracket syntax in JavaScript.
  const source = expression
    .slice(3, -2)
    .replaceAll("inputs.release-qualification", 'inputs["release-qualification"]');
  const result: unknown = runInNewContext(source, {
    github: { event_name: event, ref },
    inputs: { "release-qualification": profile },
    startsWith: (value: string, prefix: string) => value.startsWith(prefix),
    always: () => true,
    cancelled: () => false,
  });
  assert.equal(typeof result, "boolean");
  return result;
}

test("only explicit release qualification omits instrumented source measurement", () => {
  for (const [event, ref, profile, expected] of [
    ["schedule", "refs/heads/main", false, true],
    ["schedule", "refs/heads/main", true, true],
    ["workflow_dispatch", "refs/heads/main", false, true],
    ["workflow_dispatch", "refs/heads/main", true, true],
    ["workflow_dispatch", "refs/heads/fix/example", false, true],
    ["workflow_dispatch", "refs/heads/fix/example", true, true],
    ["workflow_dispatch", "refs/heads/release/v0.458.0", false, true],
    ["workflow_dispatch", "refs/tags/v0.458.0", false, true],
    ["workflow_dispatch", "refs/heads/release/v0.458.0", true, false],
    ["workflow_dispatch", "refs/tags/v0.458.0", true, false],
    ["workflow_dispatch", "refs/heads/release/v0.458.0-beta.1", true, false],
    ["pull_request", "refs/pull/1/merge", false, false],
    ["merge_group", "refs/heads/gh-readonly-queue/main/example", false, false],
    ["push", "refs/heads/main", false, false],
  ] as const) {
    assert.equal(
      condition(jobs["source-coverage"].if, event, ref, profile),
      expected,
      `${event} ${ref} release-qualification=${profile}`,
    );
  }
});

test("explicit profile refuses nonrelease and malformed release refs through its actual shell", () => {
  const step = jobs["iteration-plan"].steps.find(
    (candidate) => candidate.name === "Validate explicit release qualification",
  );
  assert.ok(step?.run);
  for (const ref of [
    "refs/heads/release/v0.458.0",
    "refs/tags/v0.458.0",
    "refs/heads/release/v0.458.0-beta.1",
  ]) {
    assert.equal(condition(step.if, "workflow_dispatch", ref, true), true);
    assert.equal(
      spawnSync("bash", ["-e", automationShellPath(step.run)], {
        env: { ...process.env, RELEASE_QUALIFICATION_REF: ref },
      }).status,
      0,
      ref,
    );
  }
  for (const ref of [
    "refs/heads/main",
    "refs/heads/fix/example",
    "refs/heads/release/v",
    "refs/heads/release/v0.458",
    "refs/heads/release/v0.458.0/extra",
    "refs/tags/v0.458.0;true",
  ]) {
    assert.equal(
      spawnSync("bash", ["-e", automationShellPath(step.run)], {
        env: { ...process.env, RELEASE_QUALIFICATION_REF: ref },
      }).status,
      1,
      ref,
    );
  }
  assert.equal(condition(step.if, "workflow_dispatch", "refs/heads/main", false), false);
});

test("parallel Rust jobs preserve setup and apply the reviewed Clippy and TS-24 changes", () => {
  const original = (
    parse(
      readRepoFile("tests", "_fixtures", "ci", "check-clippy-and-test.original.yml.txt"),
    ) as Record<string, Job>
  )["clippy-and-test"];
  const firstCommand = original.steps.findIndex((step) => step.name === "Clippy");
  assert.ok(firstCommand > 0);
  const setup = original.steps.slice(0, firstCommand);
  const taskNames = new Set(
    original.steps
      .slice(firstCommand)
      .map((step) => step.name)
      .filter((name): name is string => name !== undefined),
  );
  const tasks: Step[] = [];
  for (const id of producers) {
    assert.deepEqual(jobs[id].env, original.env, `${id} changed runtime settings`);
    const currentTask = jobs[id].steps.findIndex((step) => step.name && taskNames.has(step.name));
    assert.ok(currentTask > 0, `${id} is missing its retained task`);
    const currentSetup = structuredClone(jobs[id].steps.slice(0, currentTask));
    assert.equal(restorePinnedWildAction(currentSetup), 1, `${id} recovery adapter`);
    assert.equal(restoreVpVersionPin(currentSetup), 1, `${id} Vite+ pin`);
    const expectedSetup =
      id === "rust-clippy-portability"
        ? setup.filter((step) => step.uses !== "./.github/actions/setup-rust-script")
        : setup;
    assert.deepEqual(currentSetup, expectedSetup, `${id} changed setup`);
    tasks.push(...jobs[id].steps.slice(currentTask));
  }
  const migratedHydration = tasks.find(
    (step) => step.name === "Install Pkl CLI and hydrate pinned native fixture",
  );
  assert.equal(
    migratedHydration?.run,
    "npm install --global @pkl-community/pkl@0.27.2 && node .x/support/compat/fixtures/fixture-fetch.ts fetch --jobs 1 --fixtures element-plus",
  );
  assert.ok(migratedHydration);
  migratedHydration.run =
    "npm install --global @pkl-community/pkl@0.27.2 && git submodule update --init --force --depth 1 -- tests/_fixtures/_git/element-plus";
  const expectedTasks = structuredClone(original.steps.slice(firstCommand));
  const clippy = expectedTasks.find((step) => step.name === "Clippy");
  assert.ok(clippy?.run);
  clippy.run = clippy.run
    .replace(
      "rust-script tools/commands/ci/github/check-maestro-feature-contract.rs",
      "node tools/commands/ci/github/check-maestro-feature-contract.ts",
    )
    .replace(
      "rust-script tools/commands/ci/check-workspace-lints.rs",
      "node tools/commands/ci/check-workspace-lints.ts",
    )
    .replace(
      "rust-script tools/commands/ci/check-skeleton-todos.rs",
      "node tools/commands/ci/check-skeleton-todos.ts",
    );
  const portability = expectedTasks.find((step) => step.name === portabilityStep);
  assert.ok(portability);
  assert.equal(normalizePortabilityRun(portability.run), portabilityRunBeforeL4);
  const currentPortability = tasks.find((step) => step.name === portabilityStep);
  assert.ok(currentPortability);
  assert.equal(normalizePortabilityRun(currentPortability.run), portabilityRun);
  assert.ok(currentPortability.run !== undefined);
  portability.run = restoreRoleNames(restoreCiLibraryPaths(currentPortability.run));
  const recorded: Step[] = JSON.parse(
    restoreRoleNames(JSON.stringify(restoreCiLibraryValue(tasks))),
  );
  assert.deepEqual(recorded, expectedTasks);
  const aggregate = jobs["clippy-and-test"];
  assert.deepEqual(aggregate.needs, producers);
  assert.equal(
    aggregate.if,
    "${{ always() && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') }}",
  );
  assert.deepEqual(jobs["full-rust-report"].needs, ["full-rust-workspace", "clippy-and-test"]);
});
