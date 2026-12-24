import assert from "node:assert/strict";
import { test } from "node:test";
import { parse } from "yaml";

import {
  hostedOrBlacksmith,
  normalizeRepoText,
  readGithubYamlFiles,
  readRepoFile,
  workflowJobBody,
} from "./support/github-workflows.ts";

test("repo text helpers normalize line endings before workflow matching", () => {
  const workflow = normalizeRepoText("jobs:\r\n  check-js:\r\n    runs-on: ubuntu-24.04\r\n");

  assert.equal(workflowJobBody(workflow, "check-js"), "  check-js:\n    runs-on: ubuntu-24.04\n");
});

test("GitHub workflows opt JavaScript actions into Node 24", () => {
  for (const workflowName of [
    "11-docs-build.yml",
    "check.yml",
    "deploy-docs.yml",
    "11-miri.yml",
    "06-native-smoke.yml",
    "pkg-pr-new.yml",
    "release.yml",
    "title-policy.yml",
    "03-tool-comparison.yml",
    "11-zizmor.yml",
  ]) {
    const workflow = readRepoFile(".github", "workflows", workflowName);
    assert.match(workflow, /FORCE_JAVASCRIPT_ACTIONS_TO_NODE24:\s*true/);
  }
});

test("GitHub workflows use the current cache action", () => {
  for (const relativePath of [
    ".github/actions/setup-rust-sticky-cache/action.yml",
    ".github/workflows/03-source-comparison.yml",
    ".github/workflows/11-docs-build.yml",
    ".github/workflows/check.yml",
    ".github/workflows/deploy-docs.yml",
    ".github/workflows/10-app-e2e.yml",
    ".github/workflows/11-miri.yml",
    ".github/workflows/06-native-smoke.yml",
    ".github/workflows/release.yml",
    ".github/workflows/03-tool-comparison.yml",
  ]) {
    const file = readRepoFile(...relativePath.split("/"));
    assert.doesNotMatch(file, /uses:\s*actions\/cache@v4/, `${relativePath} still uses cache v4`);
  }
});

test("Rust sticky mounts require the backend policy before every provider call", () => {
  const action = parse(
    readRepoFile(".github", "actions", "setup-rust-sticky-cache", "action.yml"),
  ) as {
    runs?: { steps?: Array<{ name?: string; if?: string; run?: string; uses?: string }> };
  };
  const steps = action.runs?.steps ?? [];

  // Every mount has to carry the guard itself: a condition attached to one step
  // does nothing for an unconditional `stickydisk` sibling, which fails on a
  // GitHub-hosted runner instead of being skipped.
  const mounts = steps.filter((step) => step.uses?.startsWith("useblacksmith/stickydisk@"));
  assert.ok(mounts.length > 0, "expected sticky disk mounts");
  for (const mount of mounts) {
    const guard =
      mount.name === "Mount secondary Rust target sticky disk"
        ? "${{ steps.cache-policy.outputs.sticky == 'true' && steps.cache-policy.outputs.secondary == 'true' }}"
        : "${{ steps.cache-policy.outputs.sticky == 'true' }}";
    assert.equal(mount.if, guard, `unguarded sticky disk mount: ${mount.name}`);
  }
  assert.ok(
    mounts.some((mount) => mount.name === "Mount secondary Rust target sticky disk"),
    "the optional secondary mount must keep both guards",
  );

  const policy = steps.findIndex((step) => step.name === "Select the Rust cache backend");
  assert.ok(policy >= 0 && steps.indexOf(mounts[0]) > policy, "policy must precede mounts");
});

function workflowMatrixRunners(content: string): string[] {
  const record = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === "object" && !Array.isArray(value);
  const leaves = (value: unknown): string[] => {
    if (Array.isArray(value)) return value.flatMap(leaves);
    if (record(value)) return Object.values(value).flatMap(leaves);
    return typeof value === "string" && value.startsWith("${{") ? [] : [String(value)];
  };
  const matrixLabels = (value: unknown): string[] => {
    if (Array.isArray(value)) return value.flatMap(matrixLabels);
    if (!record(value)) return [];
    return Object.entries(value).flatMap(([key, child]) =>
      key === "runner" || key === "host" ? leaves(child) : matrixLabels(child),
    );
  };
  const workflow: unknown = parse(content);
  if (!record(workflow) || !record(workflow.jobs)) return [];
  return Object.values(workflow.jobs).flatMap((job) =>
    record(job) && record(job.strategy) ? matrixLabels(job.strategy.matrix) : [],
  );
}

test("matrix runner parsing covers list dimensions and excludes dispatch input descriptions", () => {
  assert.deepEqual(
    workflowMatrixRunners(`
on:
  workflow_dispatch:
    inputs:
      runner:
        description: Worker size
jobs:
  measure:
    strategy:
      matrix:
        runner:
          - blacksmith-32vcpu-ubuntu-2404
          - unreviewed-runner
        include:
          - settings: { host: windows-2025 }
  dynamic:
    strategy:
      matrix: \${{ fromJSON(needs.plan.outputs.matrix) }}
`),
    ["blacksmith-32vcpu-ubuntu-2404", "unreviewed-runner", "windows-2025"],
  );
  assert.deepEqual(
    workflowMatrixRunners(
      "jobs:\n  invalid:\n    strategy:\n      matrix:\n        runner: false\n",
    ),
    ["false"],
  );
});

test("GitHub workflows declare the expected cross-platform runner matrix", () => {
  // We use Blacksmith-hosted runners where compatible and intentionally let
  // any matching vCPU SKU pass — bumping vCPU shouldn't need a test change.
  // macOS Intel and Windows ARM still use GitHub-hosted runners because
  // Blacksmith does not offer equivalent SKUs.
  //
  // We only validate matrix `host:` / `runner:` values here; `runs-on:` is
  // usually templated (`${{ matrix.settings.host }}` or the conditional
  // `github.event_name == 'pull_request' && 'ubuntu-latest' || 'ubuntu-24.04'`)
  // and is asserted shape-by-shape further down.
  const allowedRunnerPattern =
    /^(?:ubuntu-(?:latest|2[24]\.04)(?:-arm)?|blacksmith-\d+vcpu-ubuntu-2[24]04(?:-arm)?|macos-15(?:-intel)?|blacksmith-(?:6|12)vcpu-macos-15|windows-(?:2025(?:-vs2026)?|11-arm)|blacksmith-\d+vcpu-windows-2025)$/;
  const violations: string[] = [];

  for (const { relativePath, content } of readGithubYamlFiles()) {
    for (const label of workflowMatrixRunners(content)) {
      if (!allowedRunnerPattern.test(label)) {
        violations.push(`${relativePath}: ${label}`);
      }
    }
  }

  assert.deepEqual(violations, []);

  const checkWorkflow = readRepoFile(".github", "workflows", "check.yml");
  const nativeWorkflow = readRepoFile(".github", "workflows", "06-native-smoke.yml");
  const releasePlatforms = readRepoFile("tools", "support", "github", "release-platforms.ts");

  // check.yml runs every job on the same Linux runner — we accept either the
  // GitHub-hosted label or any Blacksmith Ubuntu SKU so changing vCPU size
  // (or temporarily reverting to GitHub-hosted) doesn't churn this test.
  assert.match(checkWorkflow, new RegExp(`runs-on:\\s*${hostedOrBlacksmith("ubuntu-24.04")}`));
  assert.match(nativeWorkflow, new RegExp(`runner:\\s*${hostedOrBlacksmith("ubuntu-22.04-arm")}`));
  assert.match(nativeWorkflow, new RegExp(`runner:\\s*${hostedOrBlacksmith("macos-15")}`));
  assert.match(nativeWorkflow, new RegExp(`runner:\\s*${hostedOrBlacksmith("windows-2025")}`));
  assert.match(
    releasePlatforms,
    /host:\s*"(?:ubuntu-22\.04-arm|blacksmith-\d+vcpu-ubuntu-2204-arm)"/,
  );
  assert.match(
    releasePlatforms,
    /VIZE_RELEASE_MACOS_RUNNER\?\.trim\(\) \|\| "blacksmith-12vcpu-macos-15"/,
  );
  assert.equal((releasePlatforms.match(/host:\s*macosReleaseHost/g) ?? []).length, 4);
  assert.match(releasePlatforms, new RegExp(`host:\\s*"${hostedOrBlacksmith("windows-2025")}"`));
  const release = readRepoFile(".github", "workflows", "release.yml");
  assert.match(release, /VIZE_RELEASE_MACOS_RUNNER: "\$\{\{ vars\.VIZE_RELEASE_MACOS_RUNNER \}\}"/);
  assert.match(
    workflowJobBody(release, "version"),
    /node tools\/support\/github\/release-platforms\.ts github-output/,
  );
  assert.match(
    workflowJobBody(release, "build-cli"),
    /matrix:?[\s\S]*needs\.version\.outputs\.cli_matrix/,
  );
  assert.match(
    workflowJobBody(release, "build-native"),
    /needs\.version\.outputs\.native_build_matrix/,
  );
});

test("GitHub workflows use Node 24-compatible artifact downloads", () => {
  const violations: string[] = [];

  for (const { relativePath, content } of readGithubYamlFiles()) {
    if (/uses:\s*actions\/download-artifact@[0-9a-f]{40}\s*#\s*v[1-6](?:\b|\.)/.test(content)) {
      violations.push(`${relativePath} still uses a Node 20 artifact downloader`);
    }
  }

  assert.deepEqual(violations, []);
});

test("GitHub workflow actions are pinned by full commit SHA", () => {
  const violations: string[] = [];
  const usePattern = /^(\s*-?\s*uses:\s*)(["']?)([^\s"']+)\2\s*(?:#.*)?$/gm;

  for (const { relativePath, content } of readGithubYamlFiles()) {
    for (const match of content.matchAll(usePattern)) {
      const spec = match[3];
      if (spec.startsWith("./")) {
        continue;
      }
      const atIndex = spec.lastIndexOf("@");
      if (atIndex === -1) {
        violations.push(`${relativePath}: ${spec} has no ref`);
        continue;
      }
      const ref = spec.slice(atIndex + 1);
      if (!/^[0-9a-f]{40}$/.test(ref)) {
        violations.push(`${relativePath}: ${spec} is not pinned to a full SHA`);
      }
    }
  }

  assert.deepEqual(violations, []);
});

test("title policy workflow mutates only issue and PR metadata", () => {
  const workflow = readRepoFile(".github", "workflows", "title-policy.yml");
  const job = workflowJobBody(workflow, "issue-pr-title-policy");
  const parsed = parse(workflow) as {
    jobs?: {
      "issue-pr-title-policy"?: {
        steps?: Array<{ uses?: string; with?: { "sparse-checkout"?: string } }>;
      };
    };
  };
  const steps = parsed.jobs?.["issue-pr-title-policy"]?.steps ?? [];
  const sparseCheckoutIndex = steps.findIndex((step) => step.uses?.startsWith("actions/checkout@"));
  const nodeSetupIndex = steps.findIndex((step) => step.uses?.startsWith("actions/setup-node@"));
  const sparseCheckout = steps[sparseCheckoutIndex]?.with?.["sparse-checkout"];
  const sparseCheckoutEntries =
    sparseCheckout
      ?.split(/\r?\n/)
      .map((entry) => entry.trim())
      .filter(Boolean) ?? [];

  assert.match(workflow, /\n  issues:\n\s+types:\s+\[opened, edited, reopened\]/);
  assert.match(workflow, /\n  pull_request_target:\n/);
  assert.match(workflow, /issues:\s*write/);
  assert.match(workflow, /pull-requests:\s*write/);
  assert.match(job, /timeout-minutes:\s*5/);
  assert.match(job, /ref:\s*\$\{\{\s*github\.event\.repository\.default_branch\s*\}\}/);
  assert.deepEqual(sparseCheckoutEntries, ["tools/ci/commands/github/issue-pr-title-policy.ts"]);
  assert.match(job, /uses:\s*actions\/setup-node@[0-9a-f]{40}/);
  assert.match(job, /node-version:\s*"24\.14\.0"/);
  assert.match(job, /node tools\/ci\/commands\/github\/issue-pr-title-policy\.ts/);
  assert.doesNotMatch(job, /setup-rust-script|rust-script|rust-toolchain/);
  assert.doesNotMatch(job, /\.github\/actions\/setup-moonbit/);
  assert.doesNotMatch(job, /tools\/moon\/cmd\/github\/issue_pr_title_policy/);
  assert.doesNotMatch(
    job,
    /moon run --target native tools\/moon\/cmd\/github\/issue_pr_title_policy --/,
  );
  assert.doesNotMatch(job, /\.github\/scripts\/issue-pr-title-policy\.mjs/);
  assert.doesNotMatch(job, /github\.event\.pull_request\.head/);
  assert.ok(sparseCheckoutIndex >= 0, "title policy must use a sparse checkout");
  assert.ok(nodeSetupIndex >= 0, "title policy must install stable Node");
  assert.ok(sparseCheckoutIndex < nodeSetupIndex);
});

test("App E2E workflow keeps Blacksmith Testbox dispatch hydration separate", () => {
  const workflow = readRepoFile(".github", "workflows", "10-app-e2e.yml");
  const job = workflowJobBody(workflow, "testbox");
  const appPlanJob = workflowJobBody(workflow, "app-e2e-plan");
  const appJob = workflowJobBody(workflow, "app-e2e");

  assert.match(workflow, /\n  workflow_dispatch:\n/);
  assert.match(workflow, /testbox_id:\n\s+description:\s*Blacksmith Testbox session ID/);
  assert.match(
    job,
    /if:\s*\$\{\{\s*github\.event_name == 'workflow_dispatch' && inputs\.testbox_id != ''\s*\}\}/,
  );
  assert.match(job, /uses:\s*useblacksmith\/begin-testbox@[0-9a-f]{40}\s*# v2/);
  assert.match(job, /id:\s*begin-testbox/);
  assert.match(job, /testbox_id:\s*\$\{\{\s*inputs\.testbox_id\s*\}\}/);
  assert.match(job, /uses:\s*useblacksmith\/run-testbox@[0-9a-f]{40}\s*# v2/);
  assert.match(
    job,
    /if:\s*\$\{\{\s*always\(\) && steps\.begin-testbox\.outcome == 'success'\s*\}\}/,
  );
  assert.doesNotMatch(job, /vp run --workspace-root test|cargo test --workspace/);
  assert.match(
    appPlanJob,
    /if:\s*\$\{\{\s*github\.event_name != 'pull_request' && \(github\.event_name != 'workflow_dispatch' \|\| inputs\.testbox_id == ''\)\s*\}\}/,
  );
  // The aggregator still has to report on cancelled or failed rows, so it keeps
  // the same gate behind `always()`.
  assert.match(
    appJob,
    /if:\s*\$\{\{\s*always\(\) && github\.event_name != 'pull_request' && \(github\.event_name != 'workflow_dispatch' \|\| inputs\.testbox_id == ''\)\s*\}\}/,
  );
});

test("Linux Rust CI installs Wild linker before cargo builds", () => {
  const recovery = readRepoFile(".github", "actions", "setup-wild-http-recovery", "action.yml");
  const recoveryAction = parse(recovery) as {
    inputs: { "wild-version": { default: string } };
    runs: { steps: Array<{ uses?: string; with?: Record<string, string> }> };
  };
  const upstream = recoveryAction.runs.steps.find((step) =>
    step.uses?.startsWith("wild-linker/action@"),
  );
  assert.deepEqual(upstream, {
    if: "${{ runner.os != 'Linux' || runner.arch != 'X64' || inputs.wild-version != '0.9.0' || inputs.download-retries != '5' }}",
    uses: "wild-linker/action@0bbbfa5df4380cab8e63cb8505a1ce65e1d10203",
    with: {
      "wild-version": "${{ inputs.wild-version }}",
      "download-retries": "${{ inputs.download-retries }}",
    },
  });
  assert.equal(recoveryAction.inputs["wild-version"].default, "0.9.0");
  for (const relativePath of [
    ".github/workflows/03-source-comparison.yml",
    ".github/workflows/11-docs-build.yml",
    ".github/workflows/check.yml",
    ".github/workflows/03-criterion.yml",
    // App E2E runs every row through the shared composite action.
    ".github/actions/app-e2e-row/action.yml",
    ".github/workflows/06-native-smoke.yml",
    ".github/workflows/03-tool-comparison.yml",
    // Release CLIs link with zig (GNU, at the glibc floor) or rust-lld (musl), never Wild.
    ".github/actions/build-release-native/action.yml",
    ".github/workflows/full-source-cli.yml",
  ]) {
    const file = readRepoFile(...relativePath.split("/"));
    assert.ok(
      /uses:\s*wild-linker\/action@[0-9a-f]{40}\s*# v0\.9\.0/.test(file) ||
        /uses:\s*\.\/\.github\/actions\/setup-wild-http-recovery/.test(file),
      `${relativePath} should install the pinned Wild linker action directly or through recovery`,
    );
    assert.match(file, /wild-version:\s*"0\.9\.0"/);
  }
  const release = readRepoFile(".github", "workflows", "release.yml");
  for (const [job, recipe] of [
    ["build-cli", "build-release-cli"],
    ["build-native", "build-release-native"],
  ]) {
    assert.match(
      workflowJobBody(release, job),
      new RegExp(`uses: \\./\\.github/actions/${recipe}`),
    );
  }
});

test("Blacksmith Rust CI uses sticky disks for Cargo and target caches", () => {
  const action = readRepoFile(".github", "actions", "setup-rust-sticky-cache", "action.yml");

  assert.match(action, /uses:\s*useblacksmith\/stickydisk@[0-9a-f]{40}\s*# v1/);
  assert.match(action, /path:\s*~\/\.cargo\/registry/);
  assert.match(action, /path:\s*~\/\.cargo\/git/);
  assert.match(action, /path:\s*\$\{\{\s*steps\.cache-policy\.outputs\.target-path\s*\}\}/);
  assert.match(action, /secondary-target-path/);

  for (const workflowName of [
    "11-docs-build.yml",
    "check.yml",
    "03-criterion.yml",
    "11-fuzz.yml",
    "11-miri.yml",
    "release.yml",
    "03-tool-comparison.yml",
  ]) {
    const workflow = readRepoFile(".github", "workflows", workflowName);
    assert.match(
      workflow,
      /uses:\s*\.\/\.github\/actions\/setup-rust-sticky-cache/,
      `${workflowName} should mount Blacksmith sticky disks for Rust work`,
    );
    assert.doesNotMatch(
      workflow,
      /Swatinem\/rust-cache/,
      `${workflowName} should avoid network Rust cache on Linux-only Blacksmith jobs`,
    );
  }
  const e2e = parse(readRepoFile(".github", "workflows", "10-app-e2e.yml")) as {
    jobs: Record<string, { steps?: Array<{ uses?: string }> }>;
  };
  assert.ok(
    Object.values(e2e.jobs).some((job) =>
      job.steps?.some((step) => step.uses === "./.github/actions/app-e2e-row"),
    ),
    "App E2E must call its shared Rust build recipe",
  );
  assert.match(
    readRepoFile(".github", "actions", "app-e2e-row", "action.yml"),
    /uses:\s*\.\/\.github\/actions\/setup-rust-sticky-cache/,
  );

  const benchmarkWorkflow = readRepoFile(".github", "workflows", "03-source-comparison.yml");
  assert.match(benchmarkWorkflow, /uses:\s*\.\/head\/\.github\/actions\/setup-rust-sticky-cache/);
  assert.match(benchmarkWorkflow, /target-path:\s*head\/target/);
  assert.match(benchmarkWorkflow, /secondary-target-path:\s*base\/target/);
  assert.doesNotMatch(benchmarkWorkflow, /Swatinem\/rust-cache/);

  for (const relativePath of [
    ".github/workflows/06-native-smoke.yml",
    ".github/actions/build-release-cli/action.yml",
    ".github/actions/build-release-native/action.yml",
  ]) {
    const workflow = readRepoFile(...relativePath.split("/"));
    assert.match(
      workflow,
      /(?:if:\s*runner\.os == 'Linux'[\s\S]{0,240}setup-rust-sticky-cache|setup-rust-sticky-cache[\s\S]{0,240}if:\s*runner\.os == 'Linux')/,
    );
    assert.match(
      workflow,
      /(?:if:\s*runner\.os != 'Linux'[\s\S]{0,240}Swatinem\/rust-cache|Swatinem\/rust-cache[\s\S]{0,240}if:\s*runner\.os != 'Linux')/,
    );
  }
});
