import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { inJavascriptRoots, inRustRoots } from "../../repository-layout.ts";

const censusScripts = new Set([
  ".x/support/compat/next/croquis-consumers.ts",
  ".x/support/compat/next/lib/croquis-render.ts",
  ".x/support/compat/next/lib/croquis-shards.ts",
]);

// These exact report entrypoints and owned workflows have only Node CI
// consumers. Their tooling tests guard the import/product boundary; nearby
// release gates, shared workflows and new helpers remain conservative.
const observabilityInputs = new Set([
  ".x/ci/commands/ci-cost.ts",
  ".x/ci/commands/workflow-health.ts",
  ".x/ci/commands/development-inventory.ts",
  ".x/ci/commands/branch-age.ts",
  ".x/support/security/development-inventory.ts",
  ".github/workflows/11-workflow-health.yml",
  ".x/ci/workflows/11-workflow-health/workflow.pkl",
  ".github/workflows/11-development-inventory.yml",
  ".x/ci/workflows/11-development-inventory/workflow.pkl",
]);

// These exact Node integration drivers are consumed only by the dedicated
// Void workflow and tooling regressions. Keep its app/native/product inputs
// and any new neighboring driver conservative.
const voidHarnessInputs = new Set([
  ".x/support/compat/void/void-vue-build.ts",
  ".x/support/compat/void/vite-server.ts",
]);

// These Node-only census renderers and their owned generated reports have no
// workspace Rust input consumer. The mandatory inventory gate checks the exact
// generated shard set, including orphan files; unknown helpers/contracts stay
// conservative. A source-grounded tooling law guards the Rust consumer boundary.
export function isCensusToolingInput(path: string) {
  return (
    censusScripts.has(path) ||
    path === "docs/next/plan/croquis-consumption.md" ||
    // This exact generated rule inventory has only Node check/read consumers.
    path === "docs/next/plan/lint-substrate-ledger.tsv" ||
    /^docs\/next\/plan\/croquis-consumption\/vize(?:_[a-z0-9]+)*\.md$/.test(path)
  );
}

// This exact authored coverage ledger is consumed by Node Docs quality and
// rendering checks, with no workspace Rust or product-package consumer.
// Nearby contracts and scripts remain unknown until separately reviewed.
export function isDocsQualityToolingInput(path: string) {
  return path === "docs/quality/more-guides-coverage.json";
}

// These authored plans are compiled or read by Rust tests and compiler gates.
// Keep new contracts conservative. The dated completion ledger is verified
// prose, with no Rust input consumer; tooling still validates its docs.
export function isSharedRustInput(path: string) {
  return (
    (path.startsWith("docs/next/plan/") &&
      path !== "docs/next/plan/completion-2026-10-03.md" &&
      !isCensusToolingInput(path)) ||
    path === "cli/npm/vize/schemas/vize.config.schema.json" ||
    path.startsWith("cli/npm/vize/pkl/") ||
    path.startsWith("examples/html-conformance/")
  );
}

// Build/runtime tools outside these metadata and release directories can be
// read by Rust tests or invoked by package builds, so they remain fail-closed.
export function isToolingOnlyInput(path: string) {
  if (path.startsWith(".x/support/release/public_acceptance/")) return false;
  if (observabilityInputs.has(path) || voidHarnessInputs.has(path)) return true;
  return /^(?:tests\/tooling\/|\.x\/(?:commands\/(?:ci|release)\/|support\/(?:ci|release|compat\/github)\/|moon\/cmd\/release\/)|\.github\/workflows\/release[^/]*\.yml$)/.test(
    path,
  );
}

export function planSourceChecks(
  paths: readonly string[],
  eventName: string | null = "pull_request",
) {
  if (!["pull_request", "merge_group"].includes(eventName as string)) {
    throw new Error("expected pull_request or merge_group source planning context");
  }
  // A new source directory must be validated until its dependencies are known.
  // Compiler changes can affect the native JS binding and its package tests.
  const result = { rust: false, js: false, tooling: false, playground: false };
  for (const path of paths) {
    if (path === "shared/carton/src/config/loader/vite-runtime.mjs") {
      result.rust = result.js = result.playground = true;
      continue;
    }
    if (isCensusToolingInput(path) || isDocsQualityToolingInput(path)) {
      result.tooling = true;
      continue;
    }
    if (isSharedRustInput(path)) {
      result.rust = result.js = result.tooling = result.playground = true;
      continue;
    }
    if (
      (/^(docs\/|\.changeset\/)/.test(path) && /\.(md|mdx)$/.test(path)) ||
      /(^|\/)(README|AGENTS)\.md$/.test(path)
    )
      continue;
    if (isToolingOnlyInput(path)) {
      result.tooling = true;
      continue;
    }
    if (/^tests\/(?:_fixtures|fixtures|_helpers)\//.test(path)) {
      result.rust = result.js = result.playground = true;
      continue;
    }
    if (path.startsWith("tests/expected/") || path.startsWith("tests/davinci_test_support/")) {
      result.rust = true;
      continue;
    }
    if (
      inRustRoots(path) ||
      /^(\.x\/upstream\/forks\/|\.cargo\/|Cargo\.(toml|lock)$|rust-toolchain\.toml$)/.test(path)
    ) {
      result.rust = true;
      result.js = true;
      if (
        /^(compiler\/(?!ast\/)|next\/|shared\/shared_lib(_derive)?\/|Cargo\.(toml|lock)$|rust-toolchain\.toml$)/.test(
          path,
        )
      ) {
        result.playground = true;
      }
    } else if (
      inJavascriptRoots(path) ||
      /^(tests\/|playground\/|language_tools\/editors\/|gallery\/adapters\/vscode-art\/|package\.json$|pnpm-|\.x\/config\/)/.test(
        path,
      )
    ) {
      result.js = true;
      if (
        /^(builders\/vite\/|ffi\/node\/|cli\/npm\/vize\/|ui\/compose\/|playground\/|package\.json$|pnpm-)/.test(
          path,
        )
      ) {
        result.playground = true;
      }
    } else {
      result.rust = true;
      result.js = true;
      result.tooling = true;
      result.playground = true;
    }
  }
  return result;
}

export function changedPaths(base: string, head: string, cwd = process.cwd()) {
  return execFileSync(
    "git",
    ["diff", "--no-renames", "--name-only", "--diff-filter=ACDMRT", "-z", base, head],
    // A change that moves every package lists more paths than the default 1 MiB holds.
    { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
  )
    .split("\0")
    .filter(Boolean);
}

if (process.argv[1]?.endsWith("/plan-source-checks.ts")) {
  const [base, head, eventName = "pull_request"] = process.argv.slice(2);
  if (!/^[0-9a-f]{40}$/.test(base ?? "") || !/^[0-9a-f]{40}$/.test(head ?? "")) {
    throw new Error("expected full base and head commit SHAs");
  }
  // A new branch or an unavailable predecessor gets both gates, never a pass.
  const paths = /^0+$/.test(base) ? [".github/workflows/check.yml"] : changedPaths(base!, head!);
  if (!["pull_request", "merge_group"].includes(eventName as string))
    throw new Error("invalid source planning context");
  const plan = paths.length
    ? planSourceChecks(paths, eventName)
    : { rust: true, js: true, tooling: true, playground: true };
  const output = `rust=${plan.rust}\njs=${plan.js}\ntooling=${plan.tooling}\nplayground=${plan.playground}\n`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, output);
  process.stdout.write(
    `Scope: ${eventName}; changed paths: ${paths.length}; Rust: ${plan.rust}; JS packages: ${plan.js}; tooling: ${plan.tooling}; playground: ${plan.playground}\n`,
  );
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### Source checks\n\n| Check | Run |\n| --- | --- |\n| Rust Clippy, tests, and fixtures | ${plan.rust} |\n| JS package build and tests | ${plan.js} |\n| Tooling scripts | ${plan.tooling} |\n| Playground browser tests | ${plan.playground} |\n\nChanged paths: ${paths.length}.\n`,
    );
  }
}
