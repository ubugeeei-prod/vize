import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { allRustFeatureRows } from "../../tools/support/ci/rust-feature-tests.ts";
import { canonicalCorpusRequired } from "../../tools/support/compat/github/canonical-corpus-selection.mjs";
import { planPrChecks, prCheckOutputs } from "../../tools/support/compat/github/plan-pr-checks.ts";
import { productIntegrationPlanForEvent } from "../../tools/support/compat/github/plan-product-integrations.ts";
import {
  planToolingTests,
  toolingCaptureSelection,
} from "../../tools/support/compat/github/plan-tooling-tests.mjs";

const names = ["vize", "vize_atelier_sfc", "vize_canon", "vize_relief", "vize_vitrine"];
const cargoMetadata = {
  workspace_root: "/repo",
  workspace_members: names,
  packages: names.map((name) => ({
    id: name,
    name,
    manifest_path: `/repo/crates/${name}/Cargo.toml`,
    dependencies: name === "vize_vitrine" ? [{ path: "/repo/crates/vize" }] : [],
  })),
};
const workspace = [
  { name: "@vizejs/native", path: "npm/native", dependencies: [] },
  { name: "@vizejs/fresco-native", path: "npm/fresco-native", dependencies: [] },
  { name: "@vizejs/cli", path: "npm/cli", dependencies: ["@vizejs/native"] },
  { name: "@vizejs/ui", path: "npm/ui", dependencies: ["@vizejs/native"] },
  { name: "@vizejs/oxlint", path: "npm/linter/oxlint", dependencies: ["@vizejs/native"] },
];
const plan = (paths: string[], eventName = "merge_group") =>
  planPrChecks({ paths, eventName, labels: [], workspace, cargoMetadata });

test("a CLI-only final candidate qualifies earlier SFC and typechecker consumers", () => {
  // Its event base already contains the earlier PRs. The final diff is only CLI.
  const last = ["crates/vize/src/commands/node_module.rs"];
  const prefix = [
    "crates/vize_atelier_sfc/src/croquis/resolved.rs",
    "crates/vize_canon/src/batch/virtual_project/setup_props.rs",
    ...last,
  ];
  const final = plan(last);
  assert.deepEqual(final, plan(prefix));
  assert.deepEqual(final.rust.featureMatrix, allRustFeatureRows());
  assert.deepEqual(final.js.conformance, { fresco: true, ui: true });
  assert.deepEqual(final.native.matrix.lane, [
    "canon",
    "lsp",
    "ssr",
    "scoped-css",
    "setup",
    "vapor",
    "attributes",
    "selected-template",
  ]);
  assert.equal(prCheckOutputs(final).playground, "true");
  assert.equal(prCheckOutputs(final).tooling, "true");
  assert.equal(canonicalCorpusRequired(last, "merge_group"), true);
  // Preserve the PR's actual dependency closure and heavy-tier deferral.
  const pr = plan(last, "pull_request");
  assert.deepEqual(pr.rust.packages, ["vize", "vize_vitrine"]);
  assert.deepEqual(pr.native.deferred, ["lsp"]);
  assert.equal(pr.js.conformance.fresco, false);
  assert.equal(prCheckOutputs(pr).playground, "false");
  assert.equal(canonicalCorpusRequired(last, "pull_request"), false);
});

test("a prose-only last PR cannot hide an earlier product change", () => {
  const paths = ["README.md"];
  const merge = plan(paths);
  assert.equal(merge.rust.scope, "workspace");
  assert.equal(merge.js.scope, "workspace");
  assert.deepEqual(merge.rust.featureMatrix, allRustFeatureRows());
  assert.equal(merge.native.matrix.lane.length, 8);
  assert.equal(canonicalCorpusRequired(paths, "merge_group"), true);
  const pr = plan(paths, "pull_request");
  assert.deepEqual(pr.rust.packages, ["vize_relief"]);
  assert.deepEqual(pr.js.groups, []);
  assert.deepEqual(pr.native.matrix.lane, ["none"]);
  assert.equal(canonicalCorpusRequired(paths, "pull_request"), false);
});

test("a final queue candidate retains earlier tooling consumers and their native preparation", () => {
  const cwd = mkdtempSync(join(tmpdir(), "vize-queue-tooling-"));
  try {
    mkdirSync(join(cwd, "tests/tooling/davinci"), { recursive: true });
    mkdirSync(join(cwd, "tests/tooling/release"));
    mkdirSync(join(cwd, "npm/native"), { recursive: true });
    writeFileSync(join(cwd, "npm/native/index.js"), "export const native = true;\n");
    writeFileSync(
      join(cwd, "tests/tooling/earlier-sfc.test.ts"),
      'import "../../npm/native/index.js";\nconst source = "crates/vize_atelier_sfc/src/croquis.rs";\n',
    );
    writeFileSync(join(cwd, "tests/tooling/other.test.ts"), "");
    writeFileSync(join(cwd, "tests/tooling/lsp-smoke.test.ts"), "");
    const lastPr = ["crates/vize/src/commands/node_module.rs"];
    const pr = planToolingTests(lastPr, { cwd, eventName: "pull_request" });
    assert.deepEqual(pr.tests, []);
    const merge = planToolingTests(lastPr, { cwd, eventName: "merge_group" });
    assert.deepEqual(merge.tests, [
      "tests/tooling/earlier-sfc.test.ts",
      "tests/tooling/other.test.ts",
    ]);
    assert.deepEqual(merge.nativeBuildTests, ["tests/tooling/earlier-sfc.test.ts"]);
    assert.ok(!merge.tests.includes("tests/tooling/lsp-smoke.test.ts"));
    assert.equal(merge.dedicatedTests, pr.dedicatedTests);
    assert.equal(merge.deferredTests, pr.deferredTests);
    assert.deepEqual(Object.values(toolingCaptureSelection(lastPr, "merge_group")), [
      true,
      true,
      true,
      true,
    ]);
    assert.deepEqual(Object.values(toolingCaptureSelection(lastPr, "pull_request")), [
      false,
      false,
      false,
      false,
    ]);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("nested integration selection covers a preceding Nuxt change after a prose-only final commit", () => {
  const cwd = mkdtempSync(join(tmpdir(), "vize-queue-prefix-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  try {
    git("init", "-q");
    git("config", "user.name", "CI Test");
    git("config", "user.email", "ci@example.invalid");
    mkdirSync(join(cwd, "npm/framework/nuxt"), { recursive: true });
    writeFileSync(join(cwd, "npm/framework/nuxt/input.ts"), "export const first = true;\n");
    git("add", ".");
    git("commit", "-qm", "earlier queued product change");
    const eventBase = git("rev-parse", "HEAD");
    writeFileSync(join(cwd, "README.md"), "final queued prose change\n");
    git("add", ".");
    git("commit", "-qm", "final queued change");
    const head = git("rev-parse", "HEAD");
    assert.deepEqual(productIntegrationPlanForEvent("merge_group", eventBase, head, cwd), {
      nuxt: true,
      "musea-native": true,
      "musea-browser": true,
    });
    assert.deepEqual(productIntegrationPlanForEvent("pull_request", eventBase, head, cwd), {
      nuxt: false,
      "musea-native": false,
      "musea-browser": false,
    });
    assert.throws(() => productIntegrationPlanForEvent("merge_group", "f".repeat(40), head, cwd));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
