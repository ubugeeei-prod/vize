import { readAutomationPrograms } from "./automation-source.ts";
import { withoutGeneratedHeader } from "../../../tools/support/ci/generated-header.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

// Contract tests read the generated program; the do-not-edit notice is not part of it.
export function normalizeRepoText(content: string): string {
  return withoutGeneratedHeader(content.replace(/\r\n?/g, "\n"), "hash");
}

export function readRepoFile(...segments: string[]): string {
  return normalizeRepoText(fs.readFileSync(path.join(root, ...segments), "utf8"));
}

const wildRecoveryAction = "./.github/actions/setup-wild-http-recovery";
const pinnedWildAction = "wild-linker/action@0bbbfa5df4380cab8e63cb8505a1ce65e1d10203";

/** Reverse the reviewed Wild transport adapter while preserving every caller field. */
export function restorePinnedWildAction(
  steps: Array<{ uses?: string; with?: Record<string, unknown> }>,
): number {
  let restored = 0;
  for (const step of steps) {
    if (step.uses !== wildRecoveryAction) continue;
    assert.deepEqual(step.with, { "wild-version": "0.9.0" });
    step.uses = pinnedWildAction;
    restored += 1;
  }
  return restored;
}

/** The Vite+ CLI release that `vpVersion` in tools/ci/lib/Actions.pkl pins. */
export const pinnedVpVersion = "1.8.0";

type SetupStep = { uses?: string; with?: Record<string, unknown> };
const isSetupVp = (step: SetupStep) => step.uses?.startsWith("voidzero-dev/setup-vp@") === true;

/**
 * Reverse the Vite+ CLI pin on setup-vp steps recorded before it existed. With
 * `before`, each step gets back the version its recorded counterpart passed.
 */
export function restoreVpVersionPin(steps: SetupStep[], before?: SetupStep[]): number {
  const previous = before?.filter(isSetupVp).map((step) => step.with?.version);
  let restored = 0;
  for (const step of steps) {
    if (!isSetupVp(step)) continue;
    assert.equal(step.with?.version, pinnedVpVersion);
    const original = previous?.[restored];
    if (original === undefined) delete step.with!.version;
    else step.with!.version = original;
    restored += 1;
  }
  return restored;
}

/** Reverse the reviewed Rust 1.100.0 pin (#12954) in step inputs and environments. */
export function restoreRustToolchainPin(
  steps: Array<{ with?: Record<string, unknown>; env?: Record<string, unknown> }>,
  original: string,
): number {
  let restored = 0;
  for (const step of steps) {
    if (step.with?.toolchain === "1.100.0") {
      step.with.toolchain = original;
      restored += 1;
    }
    if (step.env?.RUSTUP_TOOLCHAIN === "1.100.0") {
      step.env.RUSTUP_TOOLCHAIN = original;
      restored += 1;
    }
  }
  return restored;
}

/** Inspect the actual caller and its closed full-only callee without rewriting jobs. */
export function checkWorkflowJobSources(
  caller = readAutomationPrograms(".github", "workflows", "check.yml"),
  callee = readAutomationPrograms(".github", "workflows", "full-qualification.yml"),
): string {
  caller = normalizeRepoText(caller);
  callee = normalizeRepoText(callee);
  const expectedCaller = `  full-qualification:
    needs: iteration-plan
    name: Full qualification
    if: \${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' || needs.iteration-plan.outputs.retirement-full == 'true' }}
    uses: ./.github/workflows/full-qualification.yml
    with:
      compare-rust-test-profile: \${{ inputs.compare-rust-test-profile == true }}
      retirement-full: \${{ needs.iteration-plan.outputs.retirement-full == 'true' }}`;
  assert.equal(workflowJobBody(caller, "full-qualification"), expectedCaller);
  const header = `name: Full qualification
on:
  workflow_call:
    inputs:
      retirement-full:
        type: boolean
        default: false
      compare-rust-test-profile: { type: boolean, default: false }
permissions: { contents: read }
env: { CARGO_TERM_COLOR: always, FORCE_JAVASCRIPT_ACTIONS_TO_NODE24: true }
jobs:
`;
  assert.ok(callee.startsWith(header), "full-only workflow authority changed");
  const jobs = callee.slice(header.length);
  const ids = [...jobs.matchAll(/^  ([a-z0-9-]+):$/gm)].map((match) => match[1]);
  assert.deepEqual(ids, [
    "v1-supported-matrix",
    "full-source-cli",
    "tooling-plan",
    "test-scripts",
    "test-scripts-gate",
    "build-js-packages",
    "full-js-package-tests",
    "full-js-original-project",
    "test-js-packages",
    "full-rust-workspace",
    "full-rust-report",
    "differential-acceptance",
    "rust-clippy-portability",
    "rust-davinci-allocations",
    "rust-native-differential",
    "clippy-and-test",
    "rust-feature-tests",
    "playground-test",
    "editor-extensions",
    "editor-host-smoke",
    "nuxt-module-qualification",
    "branch-coverage",
  ]);
  for (const id of ids)
    assert.ok(!caller.includes(`\n  ${id}:\n`), `duplicate caller/callee job: ${id}`);
  // Every returned producer is the original actual job object. The caller's
  // invocation remains visible and is required above to gate all of them.
  return `${caller}\n${jobs}`;
}

export function readGithubYamlFiles(): Array<{ relativePath: string; content: string }> {
  const files: Array<{ relativePath: string; content: string }> = [];
  const visit = (directory: string) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(fullPath);
        continue;
      }
      if (!/\.(ya?ml)$/.test(entry.name)) {
        continue;
      }
      files.push({
        relativePath: path.relative(root, fullPath),
        content: normalizeRepoText(fs.readFileSync(fullPath, "utf8")),
      });
    }
  };
  visit(path.join(root, ".github"));
  return files.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
}

export function workflowJobBody(workflow: string, jobName: string): string {
  const jobStart = workflow.indexOf(`\n  ${jobName}:\n`);
  assert.notEqual(jobStart, -1, `missing job ${jobName}`);
  const remaining = workflow.slice(jobStart + 1);
  const nextJobMatch = /\n  [a-z0-9-]+:\n/g.exec(remaining.slice(1));
  return remaining.slice(0, nextJobMatch ? nextJobMatch.index + 1 : undefined);
}

/**
 * A top-level job key's value, including any trailing comment. Scoping to the
 * owning job keeps assertions from being satisfied by a different job that
 * happens to carry the expected value.
 */
export function workflowJobField(
  workflow: string,
  jobName: string,
  field: string,
): string | undefined {
  const prefix = `    ${field}:`;
  const line = workflowJobBody(workflow, jobName)
    .split("\n")
    .find((candidate) => candidate.startsWith(prefix));
  return line?.slice(prefix.length).trim();
}

export function workflowJobRunsOn(workflow: string, jobName: string): string | undefined {
  return workflowJobField(workflow, jobName, "runs-on");
}

export function assertReleasePlatformCommandsUseRefEnv(
  workflow: string,
  jobNames: readonly string[],
): void {
  assert.doesNotMatch(
    workflow,
    /release-platforms\.rs (?:github-output|apply-cadence) "\$\{\{ github\.ref_name \}\}"/,
  );
  for (const jobName of jobNames) {
    const job = workflowJobBody(workflow, jobName);
    assert.match(job, /RELEASE_REF_NAME:\s*\$\{\{\s*inputs\.tag_name\s*\}\}/, jobName);
    assert.match(
      job,
      /release-platforms\.ts (?:github-output|apply-cadence) "\$RELEASE_REF_NAME"/,
      jobName,
    );
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// A runner label is a complete YAML scalar, so every pattern below ends at a
// label boundary. Without it the pattern only matches a prefix, and an
// assertion for `ubuntu-24.04` would be satisfied by `ubuntu-24.04-arm` (a
// different architecture) whenever the caller has no closing delimiter of its
// own.
const LABEL_BOUNDARY = "(?![\\w.-])";

// Runner pairs (hosted GitHub label, equivalent Blacksmith label) accepted by
// the workflow-shape tests. Letting either form match keeps the cross-platform
// coverage assertion strict on _which_ platforms are present without pinning the
// runner-pool vendor; switching back to GitHub-hosted shouldn't break the test
// and vice versa.
export function hostedOrBlacksmith(hostedLabel: string): string {
  if (hostedLabel === "ubuntu-22.04") {
    return `ubuntu-22\\.04${LABEL_BOUNDARY}`;
  }
  if (hostedLabel === "ubuntu-22.04-arm") {
    return `ubuntu-22\\.04-arm${LABEL_BOUNDARY}`;
  }
  if (hostedLabel === "ubuntu-24.04") {
    return `(?:ubuntu-24\\.04|blacksmith-\\d+vcpu-ubuntu-2404)${LABEL_BOUNDARY}`;
  }
  if (hostedLabel === "ubuntu-24.04-arm") {
    return `(?:ubuntu-24\\.04-arm|blacksmith-\\d+vcpu-ubuntu-2404-arm)${LABEL_BOUNDARY}`;
  }
  if (hostedLabel === "macos-15") {
    return `(?:macos-15|blacksmith-(?:6|12)vcpu-macos-15)${LABEL_BOUNDARY}`;
  }
  if (hostedLabel === "windows-2025") {
    return `(?:windows-2025|blacksmith-\\d+vcpu-windows-2025)${LABEL_BOUNDARY}`;
  }
  return `${escapeRegExp(hostedLabel)}${LABEL_BOUNDARY}`;
}

/** Match a full runner label, for callers that compare an extracted scalar. */
export function hostedOrBlacksmithExact(hostedLabel: string): RegExp {
  return new RegExp(`^${hostedOrBlacksmith(hostedLabel)}$`);
}

export type DailySourceStep = {
  id?: string;
  name?: string;
  if?: string;
  run?: string;
  uses?: string;
  with?: Record<string, string | boolean>;
  env?: Record<string, string>;
  "continue-on-error"?: boolean;
};
type DailySourceJob = {
  if?: string;
  outputs?: Record<string, string>;
  with?: Record<string, string | boolean>;
  needs?: string[] | string;
  steps?: DailySourceStep[];
  strategy?: unknown;
  "continue-on-error"?: boolean;
};
export type DailyRustSourceWorkflow = {
  jobs: Record<string, DailySourceJob>;
  on: {
    workflow_call: {
      inputs: Record<string, { type: string; required: boolean; default?: boolean }>;
    };
  };
};

// Contracts run only when selected and navigation only for PRs touching Maestro;
// each lane gets its own runner beside Clippy and doctests.
export const RUST_SOURCE_LANES =
  "${{ fromJSON(format('[\"clippy\"{0}{1}]', inputs.run-source-contracts && ',\"contracts\"' || '', github.event_name == 'pull_request' && contains(fromJSON(inputs.rust-plan).packages, 'vize_maestro') && ',\"navigation\"' || '')) }}";

export function requireDailySourceContracts(
  planWorkflow: { jobs: Record<string, DailySourceJob> },
  rustWorkflow: DailyRustSourceWorkflow,
): number {
  const plan = planWorkflow.jobs["pr-source-plan"];
  assert.equal(plan.outputs?.["source-contracts"], "${{ steps.plan.outputs.source-contracts }}");
  assert.equal(
    planWorkflow.jobs["pr-rust-source"].with?.["run-source-contracts"],
    "${{ needs.pr-source-plan.outputs.source-contracts == 'true' }}",
  );
  assert.deepEqual(rustWorkflow.on.workflow_call.inputs["run-source-contracts"], {
    type: "boolean",
    required: false,
    default: true,
  });
  const job = rustWorkflow.jobs["pr-rust-build"];
  assert.equal(job.if, "${{ inputs.run-rust }}");
  assert.equal(job["continue-on-error"], undefined);
  assert.deepEqual(job.strategy, { "fail-fast": false, matrix: { lane: RUST_SOURCE_LANES } });
  const steps = job.steps ?? [];
  const contracts = steps.findIndex(
    (step) => step.name === "Require current-tree source, API and reviewed-doc contracts",
  );
  assert.ok(contracts >= 0);
  assert.equal(steps[contracts].if, "${{ matrix.lane == 'contracts' }}");
  assert.equal(steps[contracts]["continue-on-error"], undefined);
  assert.equal(steps[contracts].id, "contract-cases");
  assert.equal(
    steps[contracts].run,
    [
      "node",
      "--test",
      "--test-concurrency=1",
      "--test-reporter=spec",
      "--test-reporter-destination=stdout",
      "--test-reporter=./tools/support/compat/github/test-case-reporter.ts",
      '--test-reporter-destination="$VIZE_TEST_CASES"',
      "tests/tooling/davinci-assertion-lint.test.ts",
      "tests/tooling/davinci-consumer-migration-surfaces.test.mjs",
      "tests/tooling/docs-reviewed-translations.test.ts",
      "tests/tooling/typecheck-divergence-report-timeout.test.ts",
      "tests/tooling/typecheck-divergence-mutation-oracle.test.ts",
      "tests/tooling/typecheck-fixture-custody.test.ts",
      "tests/tooling/davinci-canonical-corpus-native-walk.test.mjs",
      "tests/tooling/typecheck-divergence-baseline-ambient.test.ts",
      "tests/tooling/typecheck-divergence-baseline-configuration.test.ts",
      "tests/tooling/typecheck-divergence-baseline-support-corpus.test.ts",
      "tests/tooling/typecheck-divergence-baseline-support.test.ts",
      "tests/tooling/typecheck-divergence-baseline.test.ts",
      "tests/tooling/typecheck-divergence-budget.test.ts",
      "tests/tooling/typecheck-divergence-ledger.test.ts",
      "tests/tooling/typecheck-divergence-mutation-delta.test.ts",
      "tests/tooling/typecheck-divergence-report-enforcement.test.ts",
      "tests/tooling/typecheck-divergence-report-ledger.test.ts",
      "tests/tooling/typecheck-divergence-report-rejections.test.ts",
      "tests/tooling/typecheck-divergence-report.test.ts",
      "tests/tooling/typecheck-divergence.test.ts",
      "tests/tooling/typecheck-baseline-usability.test.ts",
    ].join(" "),
  );
  const custody = steps[contracts + 1];
  assert.deepEqual(custody, {
    name: "Retain mutation deadline command and fixture evidence",
    if: "${{ always() && matrix.lane == 'contracts' }}",
    uses: "actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a",
    with: {
      name: "mutation-deadline-${{ github.run_id }}-${{ github.run_attempt }}-${{ github.job }}",
      path: "target/differential/typecheck-mutation/",
      "include-hidden-files": true,
      "if-no-files-found": "warn",
      "retention-days": 7,
    },
  });
  for (const action of [
    "actions/setup-node@",
    "dtolnay/rust-toolchain@",
    "./.github/actions/setup-rust-sticky-cache",
    "./.github/actions/setup-rust-script",
  ]) {
    const setup = steps.findIndex((step) => step.uses?.startsWith(action));
    assert.ok(setup >= 0 && setup < contracts, action);
    if (action.endsWith("setup-rust-script")) {
      assert.equal(steps[setup].if, "${{ matrix.lane == 'contracts' }}");
      assert.equal(steps[setup]["continue-on-error"], undefined);
    }
  }
  const report = rustWorkflow.jobs["rust-source-report"];
  assert.ok(report.needs?.includes("pr-rust-build"));
  const gate = report.steps?.find((step) => step.name === "Require the complete Rust tier");
  assert.equal(gate?.run, "node tools/support/compat/github/require-rust-tier.ts --source");
  assert.equal(gate?.["continue-on-error"], undefined);
  assert.ok(
    (plan.steps ?? []).every(
      (step) =>
        !step.uses?.includes("rust-toolchain@") &&
        step.uses !== "./.github/actions/setup-rust-script",
    ),
  );
  return contracts;
}
