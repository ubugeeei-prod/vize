import assert from "node:assert/strict";
import { test } from "node:test";
import { parseDocument } from "yaml";
import { readAutomationPrograms } from "./support/automation-source.ts";
import { restoreQualifiedRootJob } from "./support/qualified-root-history.ts";

type Step = {
  name?: string;
  run?: string;
  if?: string;
  env?: Record<string, unknown>;
  with?: Record<string, unknown>;
};
type Job = {
  name?: string;
  needs?: string | string[];
  outputs?: Record<string, string>;
  steps?: Step[];
  with?: Record<string, unknown>;
  permissions?: Record<string, string>;
};
const document = parseDocument(readAutomationPrograms(".github/workflows/check.yml"));
assert.deepEqual(document.errors, []);
const workflow = document.toJS() as {
  on: { workflow_dispatch: { inputs: Record<string, { type: string; default: unknown }> } };
  jobs: Record<string, Job>;
};
const jobs = workflow.jobs;
const needs = (job: Job) => (typeof job.needs === "string" ? [job.needs] : (job.needs ?? []));

test("qualified source finishes before the audit, guard and original required report", () => {
  const expected = ["check-js", "check-vize-apps", "fmt-rust", "test-report"];
  assert.deepEqual(
    Object.entries(jobs)
      .flatMap(([id, job]) => (expected.includes(job.name ?? id) ? [job.name ?? id] : []))
      .sort(),
    expected.sort(),
  );
  assert.deepEqual(needs(jobs["level-deletion-audit"]), ["iteration-plan", "qualified-source"]);
  assert.deepEqual(needs(jobs["legacy-deletion-guard"]), [
    "iteration-plan",
    "level-deletion-audit",
  ]);
  assert.ok(needs(jobs["test-report"]).includes("legacy-deletion-guard"));
  assert.deepEqual(needs(jobs["qualified-source-final"]), [
    "iteration-plan",
    "qualified-source",
    "level-deletion-audit",
    "legacy-deletion-guard",
    "test-report",
  ]);
  assert.equal(
    jobs["qualified-source-final"].steps?.at(-1)?.run,
    "node tools/support/compat/github/qualified-source-run.ts finalize",
  );
  const post = new Set(["level-deletion-audit", "legacy-deletion-guard", "test-report"]);
  const visited = new Set<string>();
  const walk = (id: string) => {
    assert.equal(post.has(id), false, `${id}: parent-success cycle`);
    assert.ok(jobs[id], `unknown root source job: ${id}`);
    if (visited.has(id)) return;
    visited.add(id);
    for (const dependency of needs(jobs[id])) walk(dependency);
  };
  walk("qualified-source");
  for (const id of [
    "iteration-plan",
    "pr-source-checks",
    "instruction-counts",
    "level-dependency-direction",
    "nix-flake",
    "fmt-rust",
    "check-js",
    "semver-checks",
    "security-audit",
    "node-engine-compat",
    "check-vize-apps",
    "vue-parity",
    "full-qualification",
    "full-js-report",
    "coverage",
    "source-coverage",
  ])
    assert.ok(visited.has(id), `${id}: missing source boundary dependency`);
  assert.deepEqual(workflow.on.workflow_dispatch.inputs["deletion-audit"], {
    description: "Audit this exact independent full source for future base authority",
    type: "boolean",
    required: false,
    default: false,
  });
  assert.equal(
    jobs["check-js"].steps?.some((step) => step.run?.includes("legacy-deletion-guard.ts")),
    false,
  );
  assert.equal(
    jobs["legacy-deletion-guard"].steps?.at(-1)?.run,
    "node tools/support/compat/davinci/legacy-deletion-guard.ts",
  );
  for (const [id, job] of Object.entries(jobs))
    assert.deepEqual(
      Object.entries(job.permissions ?? {}).filter(([, permission]) => permission === "write"),
      id === "test-report" ? [["pull-requests", "write"]] : [],
    );
});

test("catalog bootstrap installs both owning parser dependencies without product scripts", () => {
  const steps = jobs["iteration-plan"].steps ?? [];
  const hydrate = steps.findIndex((step) => step.run === "git sparse-checkout disable");
  const install = steps.findIndex(
    (step) => step.name === "Install frozen catalog parser dependencies",
  );
  const plan = steps.findIndex(
    (step) => step.name === "Plan complete source jobs and product coordinates before execution",
  );
  assert.ok(hydrate >= 0 && hydrate < install && install < plan);
  assert.equal(
    steps[install].run,
    "vp install --filter ./tools --filter ./npm/cli --ignore-scripts --frozen-lockfile --prefer-offline",
  );
  for (const index of [hydrate, install, plan])
    assert.equal(steps[index].if, "${{ steps.plan.outputs.full == 'true' }}");
  const helper = readAutomationPrograms(".github/workflows/full-source-cli.yml");
  assert.ok(helper.includes("qualification-namespace"));
});

test("archival root comparison rejects changed scope, bootstrap, custody and report edges", () => {
  for (const id of [
    "iteration-plan",
    "check-js",
    "test-report",
    "full-qualification",
    "full-js-report",
  ]) {
    const original = structuredClone(jobs[id]);
    restoreQualifiedRootJob(id, original);
  }
  const changes: [string, (job: Job) => void][] = [
    [
      "iteration-plan",
      (job) => {
        job.steps!.find(
          (step) => step.name === "Plan exact legacy retirement source",
        )!.env!.MERGE_GROUP_HEAD_SHA = "foreign";
      },
    ],
    [
      "iteration-plan",
      (job) => {
        job.steps!.find((step) => step.name === "Install frozen catalog parser dependencies")!.run =
          "vp install --filter ./tools --ignore-scripts --frozen-lockfile --prefer-offline";
      },
    ],
    [
      "iteration-plan",
      (job) => {
        job.steps!.find((step) => step.name === "Retain the immutable pre-run source plan")!.with![
          "if-no-files-found"
        ] = "ignore";
      },
    ],
    [
      "iteration-plan",
      (job) => {
        job.outputs!["qualified-plan-sha256"] = "self-authenticated";
      },
    ],
    [
      "check-js",
      (job) => {
        job.steps!.find((step) => step.name === "Check JS/TS")!.if = "${{ false }}";
      },
    ],
    [
      "test-report",
      (job) => {
        job.needs = needs(job).filter((id) => id !== "legacy-deletion-guard");
      },
    ],
    [
      "full-qualification",
      (job) => {
        job.with!["retirement-full"] = false;
      },
    ],
    [
      "full-js-report",
      (job) => {
        job.needs = needs(job).filter((id) => id !== "iteration-plan");
      },
    ],
  ];
  for (const [id, mutate] of changes) {
    const changed = structuredClone(jobs[id]);
    mutate(changed);
    assert.throws(() => restoreQualifiedRootJob(id, changed), assert.AssertionError, id);
  }
});
