import { readAutomationPrograms } from "./support/automation-source.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { parse } from "yaml";

type Step = {
  name?: string;
  uses?: string;
  if?: string;
  run?: string;
  with?: Record<string, unknown>;
};
type ObservationWorkflow = {
  on: Record<string, unknown>;
  env: Record<string, string>;
  permissions: Record<string, string>;
  concurrency: { "cancel-in-progress": boolean };
  jobs: Record<string, { name: string; needs?: unknown; steps: Step[] }>;
};
const source = readAutomationPrograms(
  new URL("../../.github/workflows/pr-performance-observation.yml", import.meta.url),
);
const workflow = parse(source) as ObservationWorkflow;

function requireIndependentObservation(candidate: ObservationWorkflow): void {
  assert.deepEqual(Object.keys(candidate.on).sort(), ["pull_request", "workflow_dispatch"]);
  assert.deepEqual(candidate.on.pull_request, { types: ["opened", "synchronize", "reopened"] });
  assert.deepEqual(candidate.permissions, { contents: "read" });
  assert.equal(candidate.concurrency["cancel-in-progress"], true);
  assert.deepEqual(Object.keys(candidate.jobs), ["observe"]);
  const job = candidate.jobs.observe;
  assert.equal(job.needs, undefined);
  assert.match(job.name, /optional/i);
  assert.ok(
    job.steps.every((step) => !/enforce-pr-budget|comment-pr|gh pr merge/.test(step.run ?? "")),
  );
  const upload = job.steps.find((step) => step.uses?.startsWith("actions/upload-artifact@"));
  assert.ok(upload);
  assert.equal(upload?.if, "always()");
  assert.equal(upload.with?.["retention-days"], 90);
}

void test("every PR gets an independent read-only observation without a performance budget gate", () => {
  requireIndependentObservation(workflow);
  for (const file of ["check.yml", "pr-source-checks.yml", "release.yml"]) {
    const existing = readAutomationPrograms(
      new URL(`../../.github/workflows/${file}`, import.meta.url),
    );
    assert.doesNotMatch(
      existing,
      /pr-performance-observation|Performance observations \(optional\)/,
    );
  }
});

void test("adding a privileged trigger, threshold enforcement, or a gate dependency is rejected", () => {
  for (const mutation of [
    (value: ObservationWorkflow) => {
      value.on.pull_request_target = value.on.pull_request;
    },
    (value: ObservationWorkflow) => {
      value.permissions["pull-requests"] = "write";
    },
    (value: ObservationWorkflow) => {
      value.jobs.observe.needs = "test-report";
    },
    (value: ObservationWorkflow) => {
      value.jobs.observe.steps.push({ run: "node tools/benchmarks/scripts/enforce-pr-budget.ts" });
    },
  ]) {
    const changed = structuredClone(workflow);
    mutation(changed);
    assert.throws(() => requireIndependentObservation(changed), assert.AssertionError);
  }
});

void test("source roles, isolated fresh builds, and separate measurement artifacts stay explicit", () => {
  const steps = workflow.jobs.observe.steps;
  const checkouts = steps.filter((step) => step.uses?.startsWith("actions/checkout@"));
  assert.deepEqual(
    checkouts.map((step) => [step.with?.path, step.with?.ref, step.with?.["persist-credentials"]]),
    [
      ["driver", "${{ env.DRIVER_SHA }}", false],
      ["head", "${{ env.HEAD_SHA }}", false],
      ["base", "${{ env.BASE_SHA }}", false],
    ],
  );
  const build = steps.find(
    (step) => step.name === "Build normal source binaries in independent fresh targets",
  );
  assert.ok(build);
  assert.match(build.run ?? "", /for role in base head/);
  assert.match(build.run ?? "", /\$RUNNER_TEMP\/pr-performance-\$role-/);
  assert.match(build.run ?? "", /pr-performance-build\.ts/);
  assert.ok(
    steps.every((step) => !/actions\/cache@|setup-rust-sticky-cache/.test(step.uses ?? "")),
  );
  const linker = steps.find(
    (step) => step.uses === "./driver/.github/actions/setup-wild-http-recovery",
  );
  assert.deepEqual(linker?.with, { "wild-version": "0.9.0" });
  assert.ok(steps.indexOf(linker!) > steps.findIndex((step) => step.uses?.startsWith("dtolnay/")));
  const observe = steps.find((step) => step.name?.startsWith("Observe alternating latency"));
  assert.match(observe?.run ?? "", /--base-source "\$BASE_SHA" --head-source "\$HEAD_SHA"/);
  assert.match(observe?.run ?? "", /--runs 5 --warmups 1/);
  const install = steps.findIndex(
    (step) => step.name === "Install one pinned physical dependency provider",
  );
  const controls = steps.findIndex(
    (step) => step.name === "Validate measurement and source custody controls",
  );
  assert.ok(install >= 0 && controls > install);
});

function requireWorkflowDriver(candidate: ObservationWorkflow): void {
  assert.equal(candidate.env.DRIVER_SHA, "${{ github.workflow_sha }}");
  const steps = candidate.jobs.observe.steps;
  const checkout = steps.find((step) => step.with?.path === "driver");
  assert.equal(checkout?.with?.ref, "${{ env.DRIVER_SHA }}");
  for (const name of [
    "Install one pinned physical dependency provider",
    "Validate measurement and source custody controls",
    "Generate identical public inputs and pin the native runtime",
  ]) {
    const step = steps.find((entry) => entry.name === name);
    assert.equal(
      (step as Step & { "working-directory"?: string })?.["working-directory"],
      "driver",
    );
  }
  const build = steps.find(
    (step) => step.name === "Build normal source binaries in independent fresh targets",
  );
  assert.match(
    build?.run ?? "",
    /node driver\/tools\/benchmarks\/scripts\/pr-performance-build\.ts/,
  );
  const observe = steps.find((step) => step.name?.startsWith("Observe alternating latency"));
  assert.match(
    observe?.run ?? "",
    /node driver\/tools\/benchmarks\/scripts\/pr-performance-observation\.ts/,
  );
}

void test("older authored heads do not need to contain the measurement driver", () => {
  requireWorkflowDriver(workflow);
  for (const mutation of ["driver-is-head", "build-at-head", "observe-at-head"]) {
    const changed = structuredClone(workflow);
    if (mutation === "driver-is-head") changed.env.DRIVER_SHA = "${{ env.HEAD_SHA }}";
    else {
      const prefix =
        mutation === "build-at-head"
          ? "Build normal source binaries"
          : "Observe alternating latency";
      const step = changed.jobs.observe.steps.find((entry) => entry.name?.startsWith(prefix))!;
      step.run = step.run!.replaceAll("node driver/tools/", "node head/tools/");
    }
    assert.throws(() => requireWorkflowDriver(changed), assert.AssertionError);
  }
});

function requireStockCustodyOrder(candidate: ObservationWorkflow): void {
  const steps = candidate.jobs.observe.steps;
  const prepare = steps.findIndex((step) => step.name === "Record stock source and driver custody");
  const observe = steps.findIndex((step) => step.name?.startsWith("Observe alternating latency"));
  const retain = steps.findIndex((step) => step.name?.startsWith("Retain actual stock CLIs"));
  const publish = steps.findIndex((step) => step.name === "Publish the observation summary");
  const record = steps.findIndex((step) => step.name === "Record exact comparison sources");
  const pack = steps.findIndex(
    (step) => step.name === "Package evidence without traversing dependency symlinks",
  );
  const uploadIndex = steps.findIndex((step) => step.uses?.startsWith("actions/upload-artifact@"));
  assert.ok(record >= 0, "source recording must exist before preparation");
  assert.ok(prepare > record);
  assert.ok(
    prepare < steps.findIndex((step) => step.name?.startsWith("Build normal source binaries")),
  );
  assert.equal(retain, observe + 1);
  assert.ok(retain < publish);
  assert.equal(steps[retain]?.if, "always()");
  assert.equal(
    steps[prepare]?.run,
    "node driver/tools/benchmarks/scripts/pr-performance-retention.ts prepare",
  );
  assert.equal(
    steps[retain]?.run,
    "node driver/tools/benchmarks/scripts/pr-performance-retention.ts finish",
  );
  const upload = steps.find((step) => step.uses?.startsWith("actions/upload-artifact@"));
  assert.ok(pack > retain, "package after retaining both binaries and raw");
  assert.ok(uploadIndex > pack && uploadIndex > retain, "upload after package and retention");
  assert.equal(upload?.if, "always()");
  assert.equal(upload?.with?.["include-hidden-files"], true);
  assert.match(String(upload?.with?.path), /performance-observation\/stock-custody\//);
  assert.ok(steps.every((step) => !/autofix-stock|03f4d14c/.test(step.run ?? "")));
}

void test("the regular observer always retains owner CLIs and partial raw independently of metadata admission", () => {
  requireStockCustodyOrder(workflow);
});

void test("missing and reordered custody dependencies are rejected", () => {
  for (const mutation of [
    "missing-record",
    "missing-package",
    "upload-before-retain",
    "upload-before-package",
    "package-before-observe",
  ] as const) {
    const changed = structuredClone(workflow);
    const steps = changed.jobs.observe.steps;
    const record = steps.findIndex((step) => step.name === "Record exact comparison sources");
    const pack = steps.findIndex(
      (step) => step.name === "Package evidence without traversing dependency symlinks",
    );
    const observe = steps.findIndex((step) => step.name?.startsWith("Observe alternating latency"));
    const retain = steps.findIndex((step) => step.name?.startsWith("Retain actual stock CLIs"));
    const upload = steps.findIndex((step) => step.uses?.startsWith("actions/upload-artifact@"));
    if (mutation === "missing-record") steps.splice(record, 1);
    if (mutation === "missing-package") steps.splice(pack, 1);
    if (mutation === "upload-before-retain") {
      const [step] = steps.splice(upload, 1);
      assert(step);
      steps.splice(retain, 0, step);
    }
    if (mutation === "upload-before-package") {
      const [step] = steps.splice(upload, 1);
      assert(step);
      steps.splice(pack, 0, step);
    }
    if (mutation === "package-before-observe") {
      const [step] = steps.splice(pack, 1);
      assert(step);
      steps.splice(observe, 0, step);
    }
    assert.throws(() => requireStockCustodyOrder(changed), assert.AssertionError, mutation);
  }
});
