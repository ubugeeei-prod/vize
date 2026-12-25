import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  planAffectedRust,
  readCargoMetadata,
} from "../../tools/support/compat/github/plan-affected-rust.ts";
import {
  planAffectedJs,
  readJsWorkspace,
} from "../../tools/support/compat/github/plan-affected-js.ts";
import { planPrChecks, prCheckOutputs } from "../../tools/support/compat/github/plan-pr-checks.ts";
import {
  isToolingOnlyInput,
  planSourceChecks,
} from "../../tools/support/compat/github/plan-source-checks.ts";
import {
  localImportInputs,
  planToolingTests,
} from "../../tools/support/compat/github/plan-tooling-tests.mjs";
import {
  inJavascriptRoots,
  inRustRoots,
  productRoots,
} from "../../tools/support/repository-layout.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const cargoMetadata = readCargoMetadata(root);
const workspace = readJsWorkspace(root);
const inputs = [
  "tools/ci/commands/ci-cost.ts",
  "tools/ci/commands/workflow-health.ts",
  "tools/ci/commands/development-inventory.ts",
  "tools/ci/commands/branch-age.ts",
  "tools/support/security/development-inventory.ts",
  ".github/workflows/11-workflow-health.yml",
  "tools/ci/workflows/11-workflow-health/workflow.pkl",
  ".github/workflows/11-development-inventory.yml",
  "tools/ci/workflows/11-development-inventory/workflow.pkl",
];

test("exact reporting inputs retain tooling without selecting product dependency closures", () => {
  for (const path of inputs) {
    assert.equal(isToolingOnlyInput(path), true, path);
    assert.deepEqual(
      planSourceChecks([path]),
      { rust: false, js: false, tooling: true, playground: false },
      path,
    );
    assert.deepEqual(planAffectedRust(cargoMetadata, [path]).packages, [], path);
    assert.deepEqual(planAffectedJs(workspace, [path]).groups, [], path);
  }
});

test("reporting PRs retain the actual compiler baseline and required source contracts", () => {
  for (const eventName of ["pull_request", "merge_group"]) {
    const selected = planPrChecks({
      paths: inputs,
      labels: [],
      eventName,
      workspace,
      cargoMetadata,
    });
    assert.equal(selected.sourceContracts, true);
    assert.equal(prCheckOutputs(selected).rust, "true");
    assert.deepEqual(selected.js.groups, []);
    assert.equal(selected.native.run, false);
    assert.deepEqual(
      selected.rust.packages,
      eventName === "pull_request" ? ["vize_relief"] : planAffectedRust(cargoMetadata, []).packages,
    );
    assert.equal(selected.rust.featureTests, false);
  }
});

test("nearby release gates, unknown helpers and shared source inputs remain conservative", () => {
  const all = planAffectedRust(cargoMetadata, []);
  for (const path of [
    "tools/ci/commands/source-coverage.ts",
    "tools/ci/commands/npm-audit.ts",
    "tools/ci/commands/ci-cost-extra.ts",
    "tools/support/security/npm-audit-findings.ts",
    "tools/ci/workflows/11-development-inventory/scripts/new-helper.ts",
    ".github/workflows/11-dependency-audit.yml",
    ".github/workflows/11-development-inventory-extra.yml",
    ".github/workflows/check.yml",
    ".github/actions/setup-vp/action.yml",
    "Cargo.lock",
  ]) {
    assert.equal(isToolingOnlyInput(path), false, path);
    assert.deepEqual(
      planSourceChecks([inputs[0]!, path]),
      { rust: true, js: true, tooling: true, playground: true },
      path,
    );
    assert.deepEqual(
      planAffectedRust(cargoMetadata, [inputs[0]!, path]).packages,
      all.packages,
      path,
    );
  }
});

test("mixed source changes retain every actual Rust, package and native consumer", () => {
  for (const path of [
    "crates/vize_patina/src/lib.rs",
    "davinci/vize_l1/src/lib.rs",
    "npm/native/index.js",
    "tests/_fixtures/runtime.vue",
  ]) {
    assert.deepEqual(
      planAffectedRust(cargoMetadata, [path, ...inputs]),
      planAffectedRust(cargoMetadata, [path]),
      path,
    );
    const before = planPrChecks({
      paths: [path],
      labels: [],
      eventName: "pull_request",
      workspace,
      cargoMetadata,
    });
    const mixed = planPrChecks({
      paths: [path, ...inputs],
      labels: [],
      eventName: "pull_request",
      workspace,
      cargoMetadata,
    });
    assert.deepEqual(mixed.rust, before.rust, path);
    // The reporting command belongs to the tools workspace. It adds no product
    // package consumer or JS execution group to the actual product change.
    assert.deepEqual(
      mixed.js,
      {
        ...before.js,
        packages: [...new Set([...before.js.packages, "tools"])].sort(),
      },
      path,
    );
    assert.deepEqual(mixed.native, before.native, path);
  }
});

test("report entrypoints retain a complete Node-only import closure", () => {
  for (const path of inputs.filter((input) => input.startsWith("tools/ci/commands/"))) {
    const closure = localImportInputs(path);
    assert.equal(closure.complete, true, path);
    for (const file of closure.files) {
      assert.ok(inputs.includes(file) || file.startsWith("tools/support/ci/"), file);
      assert.doesNotMatch(
        readFileSync(join(root, file), "utf8"),
        /\b(?:from\s*|import\s*(?:\(\s*)?|require\s*\(\s*)["'](?!(?:node:|\.))[^"']+["']/u,
        file,
      );
    }
  }
});

test("tracked product sources do not consume the scoped reports", () => {
  const paths = execFileSync(
    "git",
    ["ls-files", "-z", "--", ...productRoots, "playground", "editors", "examples", "docs/theme"],
    { cwd: root, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
  )
    .split("\0")
    .filter((path) => /\.(?:rs|[cm]?[jt]sx?|vue|json|pkl|sh)$/u.test(path));
  assert.ok(paths.some((path) => inRustRoots(path)));
  assert.ok(paths.some((path) => inJavascriptRoots(path)));
  for (const path of paths)
    assert.doesNotMatch(
      readFileSync(join(root, path), "utf8"),
      /ci-cost|workflow-health|development-inventory|branch-age/u,
      path,
    );
});

test("affected tooling still selects reporting regressions and this source-scope boundary", () => {
  const selected = planToolingTests(inputs);
  for (const path of [
    "tests/tooling/observability-cli.test.ts",
    "tests/tooling/branch-age.test.ts",
    "tests/tooling/development-inventory.test.ts",
    "tests/tooling/observability-source-scope.test.ts",
  ])
    assert.ok(selected.tests.includes(path), path);
});
