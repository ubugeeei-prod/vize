import { beforeCoverageCacheBypass } from "./support/coverage-cache-successor.ts";
import { restoreComposedSourceReport } from "./support/composed-report-contract.ts";
import { restoreCiLibraryPaths } from "./support/ci-library-paths.ts";
import { automationShellPath, readAutomationPrograms } from "./support/automation-source.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { parse } from "yaml";
import { context, evaluate } from "./support/frontend-runner-context.ts";
import { restoreReviewedCheckout } from "./support/frontend-checkout-contract.ts";
import { beforeV1ReleaseRouting } from "./support/full-qualification-channel-contract.ts";
import { plannedRunnerCondition } from "./support/planned-runner.ts";
import {
  restoreCheckJsCasePacket,
  restoreHistoryToolchainSelection,
  restoreNativeRuntimeCasePacket,
  restoreNodeEngineCasePacket,
  restoreTestReportComment,
  restoreToolingCasePacketJob,
} from "./support/frontend-case-reporting.ts";
import { restorePlaygroundCaseReporting } from "./support/frontend-playground-reporting.ts";
import { helperAbiStep, restoreContentMapperHelperAbi } from "./support/frontend-helper-abi.ts";
import {
  checkWorkflowJobSources,
  restorePinnedWildAction,
  restoreRustToolchainPin,
  restoreVpVersionPin,
} from "./support/github-workflows.ts";

type Step = { name?: string; uses?: string; if?: string; with?: Record<string, unknown> } & Record<
  string,
  unknown
>;
type Job = { "runs-on"?: string; if?: string; steps?: Step[] } & Record<string, unknown>;
type Workflow = { jobs: Record<string, Job> };
const maximumRunner = "blacksmith-32vcpu-ubuntu-2404";
const hosted = "ubuntu-24.04";
const fastEvents = ["pull_request", "merge_group", "push"];
const selectors = [
  {
    name: "check",
    file: ".github/workflows/check.yml",
    jobs: ["iteration-plan", "fmt-rust", "check-js", "security-audit", "node-engine-compat"],
    original: "0577d82da5d8cd83b109422085d84902edb51c0a0e45407f09301f54c9a1b451",
  },
  {
    name: "pr-source-checks",
    file: ".github/workflows/pr-source-checks.yml",
    jobs: ["pr-source-plan", "ci-selection-tests"],
    original: "8e0cd4235906c25bbe58bc670fd2689c070aacd7321d6b770764c11ecfcc41fb",
  },
] as const;
const workflows = selectors.map((specification) => {
  const before = fs.readFileSync(
    new URL(
      "./fixtures/frontend-runner-pool/" + specification.name + ".before.yml.txt",
      import.meta.url,
    ),
    "utf8",
  );
  assert.equal(createHash("sha256").update(before).digest("hex"), specification.original);
  const after = restoreCiLibraryPaths(
    readAutomationPrograms(new URL("../../" + specification.file, import.meta.url), "utf8"),
  );
  const workflow = parse(after) as Workflow;
  if (specification.name === "check") {
    // The schedule-only job now runs through the qualified reusable workflow.
    const complete = parse(checkWorkflowJobSources(after)) as Workflow;
    workflow.jobs["branch-coverage"] = complete.jobs["branch-coverage"];
  }
  return { specification, before: parse(before) as Workflow, after: workflow };
});

// Zero-compute plan and report jobs moved back to hosted Ubuntu so they skip the
// 32-vCPU queue; every other field of these jobs stays reviewed below.
const hostedZeroComputeJobs = new Set([
  "iteration-plan",
  "test-report",
  "pr-source-plan",
  "affected-tooling-report",
]);

function restoreMaximumRunner(file: string, id: string, job: Job, original: Job) {
  if (job["runs-on"] === original["runs-on"]) return 0;
  // A planner-selected skip runs hosted; the selected path keeps the maximum runner.
  if (plannedRunnerCondition(file, id, job["runs-on"]) !== undefined) {
    assert.equal(original["runs-on"], maximumRunner, id);
    job["runs-on"] = original["runs-on"];
    return 0;
  }
  if (hostedZeroComputeJobs.has(id) && job["runs-on"] === hosted) {
    assert.equal(original["runs-on"], maximumRunner);
    job["runs-on"] = original["runs-on"];
    return 0;
  }
  assert.equal(original["runs-on"], hosted);
  assert.equal(job["runs-on"], maximumRunner);
  job["runs-on"] = original["runs-on"];
  return 1;
}

const providerStep = {
  name: "Provision the locked Full Rust native runtime",
  run: "node tools/support/compat/github/full-rust-runtime.ts",
};
const providerArtifact = {
  name: "Retain source coverage native runtime provider",
  if: "${{ always() }}",
  uses: "actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a",
  with: {
    name: "source-coverage-native-runtime-${{ github.sha }}-${{ github.run_id }}-${{ github.run_attempt }}",
    path: "target/nextest/full/native-runtime-provider.json",
    "if-no-files-found": "warn",
    "retention-days": 14,
  },
};

function restoreCoverageBeforeRuntimeProvisioning(job: Job) {
  const steps = job.steps;
  assert(steps);
  for (const [expected, before, after] of [
    [providerStep, "Install cargo-llvm-cov", "Source coverage report"],
    [
      providerArtifact,
      "Retain raw source coverage native syntax packets",
      "Verify source coverage summary",
    ],
  ] as const) {
    const matches: number[] = steps.flatMap((step, index) =>
      step.name === expected.name ? [index] : [],
    );
    assert.equal(matches.length, 1, "exactly one reviewed provider step is required");
    const index = matches[0];
    assert.deepEqual(steps[index], expected);
    assert.equal(steps[index - 1]?.name, before);
    assert.equal(steps[index + 1]?.name, after);
    steps.splice(index, 1);
  }
}

function restoreSubmoduleFixtureHydration(job: Job) {
  const step = job.steps?.find(
    (candidate) => candidate.name === "Install Pkl CLI and hydrate pinned native fixture",
  );
  assert(step);
  assert.equal(
    step.run,
    "npm install --global @pkl-community/pkl@0.27.2 && node tools/support/compat/fixtures/fixture-fetch.ts fetch --jobs 1 --fixtures element-plus",
  );
  step.run =
    "npm install --global @pkl-community/pkl@0.27.2 && git submodule update --init --force --depth 1 -- tests/_fixtures/_git/element-plus";
}

function restoreCoverageSummaryPublisher(job: Job, original: Job) {
  const steps = job.steps;
  const originalSteps = original.steps;
  assert(steps && originalSteps);

  const originalSetupIndex = originalSteps.findIndex(
    (step) => step.uses === "./.github/actions/setup-rust-script",
  );
  assert.equal(originalSetupIndex >= 0, true);
  assert(!steps.some((step) => step.uses === "./.github/actions/setup-rust-script"));
  steps.splice(originalSetupIndex, 0, structuredClone(originalSteps[originalSetupIndex]));

  const publisher = steps.find((step) => step.name === "Coverage report");
  const originalPublisher = originalSteps.find((step) => step.name === "Coverage report");
  assert(publisher && originalPublisher);
  assert(typeof originalPublisher.run === "string");
  const originalPublisherRun = originalPublisher.run;
  assert.deepEqual(publisher, {
    ...originalPublisher,
    run: "node tools/commands/ci/github/write-coverage-summary.ts",
  });
  publisher.run = originalPublisherRun;
}

function restoreCheckJs(job: Job, original: Job) {
  const steps = job.steps;
  assert(steps);
  const index = steps.findIndex((step) => step.id === "resource-budgets");
  assert(index >= 0);
  assert.equal(steps[index + 4]?.name, "Check Davinci source inventories");
  const changed = "${{ steps.resource-budgets.outputs.changed == 'true' }}";
  const env = {
    BASE_SHA: "${{ github.event.pull_request.base.sha || github.event.merge_group.base_sha }}",
  };
  const reviewed = steps.slice(index, index + 4).map((step) =>
    typeof step.run === "string"
      ? { ...step, run: path.basename(automationShellPath(step.run, "check")) }
      : step,
  );
  assert.deepEqual(reviewed, [
    {
      name: "Select Davinci resource budget changes",
      id: "resource-budgets",
      if: "${{ github.event_name == 'pull_request' || github.event_name == 'merge_group' }}",
      env,
      run: "select-davinci-resource-budget-changes.sh",
    },
    {
      uses: "dtolnay/rust-toolchain@d1031067263f94b142dd6c0ce24c5eb9d02d52a0",
      with: { toolchain: "stable" },
      if: changed,
    },
    { uses: "./.github/actions/setup-rust-script", if: changed },
    {
      name: "No resource ceiling is loosened against the base",
      if: changed,
      env,
      run: "no-resource-ceiling-is-loosened-against-the-base.sh",
    },
  ]);
  steps.splice(index, reviewed.length);
  restoreCheckJsCasePacket(job, original);
}

// Pull requests also measure the instruction ceilings; the job is otherwise unchanged.
function restoreQueueOnlyInstructionCeilings(job: Job) {
  const pullRequest = "github.event_name == 'pull_request' || ";
  assert.equal(String(job.if).split(pullRequest).length, 2, "one pull-request ceilings predicate");
  job.if = String(job.if).replace(pullRequest, "");
}

test("the reviewed frontend runner transition preserves every original job contract", () => {
  let selectedJobs = 0,
    protectedJobs = 0,
    restoredHostedJobs = 0;
  for (const { specification, before: historical, after } of workflows) {
    const before = structuredClone(historical);
    const restored = structuredClone(after);
    if (specification.name === "pr-source-checks") restoreComposedSourceReport(before, restored);
    for (const [id, original] of Object.entries(before.jobs)) {
      const current = restored.jobs[id];
      assert(current, id);
      restoredHostedJobs += restoreMaximumRunner(
        path.basename(specification.file),
        id,
        current,
        original,
      );
    }
    // Every setup-vp step now passes the pinned Vite+ CLI version.
    for (const [id, job] of Object.entries(restored.jobs))
      restoreVpVersionPin(job.steps ?? [], before.jobs[id]?.steps);
    let restoredWildSteps = 0;
    if (specification.name === "check") {
      for (const site of ["iteration-plan", "full-qualification"] as const)
        restored.jobs[site] = beforeV1ReleaseRouting(restored.jobs[site], site);
      restoredWildSteps += Object.values(restored.jobs).reduce(
        (count, job) => count + restorePinnedWildAction(job.steps ?? []),
        0,
      );
      for (const site of ["iteration-plan", "test-report"] as const)
        restoreReviewedCheckout(restored.jobs[site], before.jobs[site], site);
      restored.jobs["source-coverage"] = beforeCoverageCacheBypass(
        restored.jobs["source-coverage"],
        "source",
      );
      restored.jobs["branch-coverage"] = beforeCoverageCacheBypass(
        restored.jobs["branch-coverage"],
        "branch",
      );
      restoreCoverageBeforeRuntimeProvisioning(restored.jobs["source-coverage"]);
      restoreSubmoduleFixtureHydration(restored.jobs["source-coverage"]);
      restoreQueueOnlyInstructionCeilings(restored.jobs["instruction-counts"]);
      restoreCoverageSummaryPublisher(restored.jobs.coverage, before.jobs.coverage);
      restoreTestReportComment(restored, before);
      restoreCheckJs(restored.jobs["check-js"], before.jobs["check-js"]);
      restoreNodeEngineCasePacket(
        restored.jobs["node-engine-compat"],
        before.jobs["node-engine-compat"],
      );
      restoreContentMapperHelperAbi(restored.jobs["node-engine-compat"]);
      // The MSRV SemVer lane follows the Rust 1.100.0 bump; the job is otherwise unchanged.
      const semver = restored.jobs["semver-checks"].steps ?? [];
      assert.equal(restoreRustToolchainPin(semver, "1.99.0"), 2);
      const marker = semver.find(
        (step) => step.name === "Use candidate version for SemVer classification",
      );
      assert.equal(marker?.run, ': > "$RUNNER_TEMP/semver-change-marker.txt"');
      // The predecessor represented this single line as a YAML block scalar.
      marker!.run += "\n";
    }
    if (specification.name === "pr-source-checks") {
      restoreReviewedCheckout(
        restored.jobs["pr-source-plan"],
        before.jobs["pr-source-plan"],
        "pr-source-plan",
      );
      restoreHistoryToolchainSelection(
        restored.jobs["ci-selection-tests"],
        before.jobs["ci-selection-tests"],
      );
      restoreToolingCasePacketJob(restored, before);
      restorePlaygroundCaseReporting(restored, before);
      // The native lane follows the checked-in Rust 1.100.0 channel.
      const nativeEnv = restored.jobs["pr-native-runtime"].env as Record<string, string>;
      assert.equal(nativeEnv.VIZE_NATIVE_RUST_TOOLCHAIN, "1.100.0");
      nativeEnv.VIZE_NATIVE_RUST_TOOLCHAIN = "1.99.1";
      restoredWildSteps += restorePinnedWildAction(restored.jobs["pr-native-runtime"].steps ?? []);
      restoreNativeRuntimeCasePacket(
        restored.jobs["pr-native-runtime"],
        before.jobs["pr-native-runtime"],
      );
    }
    assert.equal(restoredWildSteps, specification.name === "check" ? 4 : 1);
    for (const id of specification.jobs) {
      const original = before.jobs[id],
        updated = after.jobs[id],
        target = restored.jobs[id];
      assert(original && updated && target, id);
      assert.equal(original["runs-on"], maximumRunner);
      assert.equal(
        updated["runs-on"],
        hostedZeroComputeJobs.has(id)
          ? hosted
          : plannedRunnerCondition(path.basename(specification.file), id, updated["runs-on"])
            ? updated["runs-on"]
            : maximumRunner,
      );
      selectedJobs += 1;
    }
    for (const [id, job] of Object.entries(before.jobs)) {
      if (!specification.jobs.some((selected) => selected === id)) {
        assert.deepEqual(restored.jobs[id], job, specification.name + "/" + id);
        protectedJobs += 1;
      }
    }
    const originalJobs = Object.fromEntries(
      Object.keys(before.jobs).map((id) => [id, restored.jobs[id]]),
    );
    assert.deepEqual(
      originalJobs,
      before.jobs,
      "all original job commands, toolchains, needs, predicates, outputs and budgets",
    );
  }
  assert.equal(selectedJobs, 7);
  assert.equal(protectedJobs, 24, "source report is composed");
  assert.equal(restoredHostedJobs, 1);
});

test("history selection refuses missing, duplicate, moved and unknown command changes", () => {
  const workflow = workflows.find((entry) => entry.specification.name === "pr-source-checks");
  assert(workflow);
  const original = workflow.before.jobs["ci-selection-tests"];
  const current = workflow.after.jobs["ci-selection-tests"];
  assert(original && current);
  const restored = structuredClone(current);
  restoreHistoryToolchainSelection(restored, original);
  restored["runs-on"] = maximumRunner;
  assert.deepEqual(restored, original);
  const added = "tests/tooling/native-history-toolchain.test.ts";
  const previous = "tests/tooling/native-history-profile.test.ts";
  for (const mutate of [
    (command: string) => command.replace(" " + added, ""),
    (command: string) => command.replace(added, added + " " + added),
    (command: string) => command.replace(previous + " " + added, added + " " + previous),
    (command: string) => command.replace(added, "tests/tooling/unreviewed-toolchain.test.ts"),
  ]) {
    const changed = structuredClone(current);
    const step = changed.steps?.find(
      (candidate) => candidate.name === "Test CI selection when its inputs change",
    );
    assert(step && typeof step.run === "string");
    step.run = mutate(step.run);
    assert.throws(() => restoreHistoryToolchainSelection(changed, original), assert.AssertionError);
  }
  const extra = structuredClone(current);
  const step = extra.steps?.find(
    (candidate) => candidate.name === "Test CI selection when its inputs change",
  );
  assert(step);
  step.if = "${{ success() }}";
  assert.throws(() => restoreHistoryToolchainSelection(extra, original), assert.AssertionError);
});

test("source coverage refuses unknown provider mutations while retaining the archived workflow", () => {
  const current = workflows.find((entry) => entry.specification.name === "check")?.after.jobs[
    "source-coverage"
  ];
  assert(current);
  for (const mutate of [
    (job: Job) => job.steps?.push(structuredClone(providerStep)),
    (job: Job) => job.steps?.push(structuredClone(providerArtifact)),
    (job: Job) => {
      const step = job.steps?.find((step) => step.name === providerStep.name);
      assert(step);
      step.run = "node unreviewed-provider.ts";
    },
    (job: Job) => {
      const step = job.steps?.find((step) => step.name === providerArtifact.name);
      assert(step);
      step.if = "${{ success() }}";
    },
    (job: Job) => {
      const index = job.steps?.findIndex((step) => step.name === providerStep.name);
      assert(index != null && index >= 0 && job.steps);
      job.steps.splice(index, 1);
    },
  ]) {
    const changed = structuredClone(current);
    mutate(changed);
    assert.throws(() => restoreCoverageBeforeRuntimeProvisioning(changed), assert.AssertionError);
  }
});

test("all existing frontend job and step truth tables stay identical", () => {
  let vectors = 0;
  for (const { specification, before, after } of workflows) {
    for (const id of specification.jobs) {
      const original = before.jobs[id],
        updated = structuredClone(after.jobs[id]);
      assert(original && updated, id);
      if (specification.name === "check" && id === "check-js") restoreCheckJs(updated, original);
      if (specification.name === "check" && id === "node-engine-compat") {
        restoreNodeEngineCasePacket(updated, original);
        restoreContentMapperHelperAbi(updated);
      }
      if (specification.name === "pr-source-checks" && id === "ci-selection-tests")
        restoreHistoryToolchainSelection(updated, original);
      if (specification.name === "pr-source-checks" && id === "pr-source-plan")
        restoreReviewedCheckout(updated, original, "pr-source-plan");
      const predicates = [{ before: original.if ?? "true", after: updated.if ?? "true" }];
      for (const [index, step] of (original.steps ?? []).entries()) {
        const counterpart = updated.steps?.[index];
        assert(counterpart, id + "/step" + index);
        predicates.push({ before: step.if ?? "true", after: counterpart.if ?? "true" });
      }
      for (const event of [...fastEvents, "schedule", "workflow_dispatch"]) {
        for (const dependencies of ["true", "false"]) {
          for (const cancelled of [false, true]) {
            const input = context(event, dependencies, cancelled);
            for (const predicate of predicates) {
              const expected = evaluate(predicate.before, input);
              assert.equal(typeof expected, "boolean");
              assert.equal(evaluate(predicate.after, input), expected);
              vectors += 1;
            }
          }
        }
      }
    }
  }
  assert.equal(vectors, 940);
});

test("the exact helper ABI step depends only on the engines selection", () => {
  const current = workflows.find((entry) => entry.specification.name === "check")?.after.jobs[
    "node-engine-compat"
  ];
  assert(current);
  const restored = structuredClone(current);
  restoreContentMapperHelperAbi(restored);
  let vectors = 0;
  for (const event of [...fastEvents, "schedule", "workflow_dispatch"]) {
    for (const dependencies of ["true", "false"]) {
      for (const engines of ["true", "false"]) {
        for (const cancelled of [false, true]) {
          const input = context(event, dependencies, cancelled);
          input.needs["iteration-plan"].outputs.engines = engines;
          assert.equal(evaluate(helperAbiStep.if, input), engines === "true");
          vectors += 1;
        }
      }
    }
  }
  assert.equal(vectors, 40);
});

test("helper ABI inversion rejects missing, duplicate, moved and unknown step changes", () => {
  const current = workflows.find((entry) => entry.specification.name === "check")?.after.jobs[
    "node-engine-compat"
  ];
  assert(current?.steps);
  for (const mutate of [
    (steps: Step[], index: number) => steps.splice(index, 1),
    (steps: Step[], index: number) => steps.splice(index, 0, structuredClone(helperAbiStep)),
    (steps: Step[], index: number) => steps.push(...steps.splice(index, 1)),
    (steps: Step[], index: number) => (steps[index].name = "Unreviewed helper check"),
    (steps: Step[], index: number) => (steps[index].if = "${{ true }}"),
    (steps: Step[], index: number) => (steps[index].run = "true"),
    (steps: Step[], index: number) => (steps[index]["continue-on-error"] = true),
    (steps: Step[], index: number) => (steps[index].env = { UNREVIEWED: "true" }),
  ]) {
    const changed = structuredClone(current);
    const steps = changed.steps!;
    mutate(
      steps,
      steps.findIndex((step) => step.name === helperAbiStep.name),
    );
    assert.throws(() => restoreContentMapperHelperAbi(changed), assert.AssertionError);
  }
});

test("test report inversions reject any other change to the report or tooling jobs", () => {
  const find = (name: string) => {
    const entry = workflows.find((candidate) => candidate.specification.name === name);
    assert(entry);
    return entry;
  };
  const check = find("check");
  for (const mutate of [
    (current: Workflow) => {
      current.jobs["test-report"].permissions = { contents: "write" };
    },
    (current: Workflow) => {
      const steps = current.jobs["test-report"].steps;
      assert(steps);
      steps.at(-1)!.run = "true";
    },
    (current: Workflow) => {
      const steps = current.jobs["test-report"].steps;
      assert(steps);
      delete steps.at(-1)!["continue-on-error"];
    },
    (current: Workflow) => {
      current.jobs["test-report"].steps?.push({ name: "Another step", run: "true" });
    },
  ]) {
    const current = structuredClone(check.after);
    mutate(current);
    assert.throws(() => restoreTestReportComment(current, check.before), assert.AssertionError);
  }
  const source = find("pr-source-checks");
  const renamed = structuredClone(source.after);
  const worker = renamed.jobs["affected-tooling"].steps?.at(-1);
  assert(worker);
  worker.with = { ...(worker.with as Record<string, string>), job: "Affected tooling" };
  assert.throws(() => restoreToolingCasePacketJob(renamed, source.before), assert.AssertionError);
});
