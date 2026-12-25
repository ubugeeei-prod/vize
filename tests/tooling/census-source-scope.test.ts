import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { planSourceChecks } from "../../.x/support/compat/github/plan-source-checks.ts";
import { planAffectedRust } from "../../.x/support/compat/github/plan-affected-rust.ts";
import { fixture } from "./_helpers/rust-workspace-fixture.ts";

void test("known census renderers and owned reports retain tooling without product source lanes", () => {
  const paths = [
    ".x/support/compat/next/croquis-consumers.ts",
    ".x/support/compat/next/lib/croquis-render.ts",
    ".x/support/compat/next/lib/croquis-shards.ts",
    "docs/next/plan/croquis-consumption.md",
    "docs/next/plan/croquis-consumption/vize.md",
    "docs/next/plan/croquis-consumption/vize_shared_lib_derive.md",
    "docs/next/plan/croquis-consumption/vize_compiler_sfc.md",
  ];
  for (const path of paths) {
    assert.deepEqual(
      planSourceChecks([path]),
      { rust: false, js: false, tooling: true, playground: false },
      path,
    );
  }
  assert.deepEqual(planSourceChecks(paths, "merge_group"), planSourceChecks(paths));
});

void test("mixed census changes retain every native, workflow and shared configuration lane", () => {
  for (const path of [
    "next/l1/src/lib.rs",
    "compiler/sfc/src/native/setup.rs",
    "tests/expected/native/setup.snap",
    "tests/tooling/native-sfc-js-setup-reference.test.ts",
    ".github/actions/test-native-js-setup/action.yml",
    ".github/workflows/pr-source-checks.yml",
    "Cargo.lock",
    ".cargo/config.toml",
    "cli/npm/vize/schemas/vize.config.schema.json",
    "docs/next/plan/key-manifests.md",
    "docs/next/plan/budgets.toml",
  ]) {
    assert.deepEqual(
      planSourceChecks(["docs/next/plan/croquis-consumption/vize_ir_l1.md", path]),
      { ...planSourceChecks([path]), tooling: true },
      path,
    );
  }
});

void test("unknown census helpers and authored contracts keep the full conservative source fallback", () => {
  for (const path of [
    ".x/support/compat/next/lib/croquis-analysis.ts",
    ".x/support/compat/next/lib/new-census-helper.mjs",
    ".x/support/compat/next/croquis-consumers.rs",
    "docs/next/plan/croquis-consumption.schema.json",
    "docs/next/plan/croquis-consumption/contract.md",
    "docs/next/plan/croquis-consumption/vize_ir_l1.json",
    "docs/next/plan/croquis-consumption/vize_ir_l1.rs.md",
    "docs/next/plan/croquis-consumption/nested/vize_ir_l1.md",
    "docs/next/plan/croquis-consumption/../key-manifests.md",
  ]) {
    assert.deepEqual(
      planSourceChecks([path]),
      { rust: true, js: true, tooling: true, playground: true },
      path,
    );
  }
});

void test("named census renderers and reports remain outside workspace Rust source inputs", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const workspace = readFileSync(join(root, "Cargo.toml"), "utf8")
    .split(/^\[/m)
    .find((section) => /^workspace\]\r?\n/.test(section));
  assert.ok(workspace, "workspace manifest section must be available");
  const members = /^members\s*=\s*\[([^\]]*)\]/m.exec(workspace);
  assert.ok(members, "workspace member list must be available");
  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) visit(path);
      else if (entry.isFile() && entry.name.endsWith(".rs")) {
        assert.doesNotMatch(
          readFileSync(path, "utf8"),
          /croquis-(?:consumption|consumers|render|shards)/,
          path,
        );
      }
    }
  };
  const paths = members[1]
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  assert.ok(paths.length, "workspace member list must not be empty");
  for (const path of paths) {
    const member = /^"((?:\.?[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+)",?$/.exec(path);
    assert.ok(member, `workspace member syntax requires source-scope review: ${path}`);
    visit(join(root, member[1]));
  }
});

void test("census-only reports and exact Node renderers select no workspace Rust packages", () => {
  const plan = planAffectedRust(fixture(), [
    "docs/next/plan/croquis-consumption.md",
    "docs/next/plan/croquis-consumption/vize_compiler_sfc.md",
    ".x/support/compat/next/croquis-consumers.ts",
    ".x/support/compat/next/lib/croquis-render.ts",
    ".x/support/compat/next/lib/croquis-shards.ts",
  ]);
  assert.equal(plan.scope, "none");
  assert.deepEqual(plan.packages, []);
  assert.deepEqual(plan.reasons, []);
});

void test("mixed census and Rust changes preserve every transitive actual consumer", () => {
  const path = "crates/syntax/src/lib.rs";
  assert.deepEqual(
    planAffectedRust(fixture(), [
      path,
      "docs/next/plan/croquis-consumption/vize_ir_l1.md",
      ".x/support/compat/next/lib/croquis-render.ts",
    ]),
    planAffectedRust(fixture(), [path]),
  );
});

void test("census stays metadata-only in queue while workflow changes and unknown contracts remain broad", () => {
  const metadata = fixture();
  const all = planAffectedRust(metadata, ["Cargo.lock"]);
  const census = "docs/next/plan/croquis-consumption/vize_ir_l1.md";
  assert.deepEqual(planAffectedRust(metadata, [census], "merge_group").packages, []);
  for (const path of [
    ".github/workflows/pr-source-checks.yml",
    ".github/actions/test-native-js-setup/action.yml",
    "Cargo.lock",
    ".cargo/config.toml",
    "cli/npm/vize/schemas/vize.config.schema.json",
    "docs/next/plan/key-manifests.md",
    "docs/next/plan/croquis-consumption/contract.md",
    "docs/next/plan/croquis-consumption/vize_ir_l1.json",
    ".x/support/compat/next/lib/new-census-helper.mjs",
  ]) {
    const plan = planAffectedRust(metadata, [census, path]);
    assert.equal(plan.scope, "workspace", path);
    assert.deepEqual(plan.packages, all.packages, path);
    assert.ok(plan.reasons.length, path);
  }
});
