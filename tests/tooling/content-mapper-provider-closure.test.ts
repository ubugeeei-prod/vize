import { readToolingProgram } from "./support/program-path.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { parse } from "yaml";

import {
  closureTestDirectoryName,
  providerClosureRole,
  providerClosureTests,
  typescriptPackageDirectory,
} from "../../.x/support/compat/content-mapper/provider-closure.ts";
import { readRepoFile } from "./support/github-workflows.ts";

type Step = {
  name?: string;
  if?: string;
  run?: string;
  uses?: string;
  shell?: string;
  env?: Record<string, string>;
  with?: Record<string, string>;
};

test("the exact Content Mapper provider closure retains all six original checks", () => {
  assert.equal(providerClosureRole, "standard-go-d6-vue35");
  assert.equal(providerClosureTests.length, 6);
  assert.equal(new Set(providerClosureTests).size, providerClosureTests.length);
  assert.deepEqual(providerClosureTests, [
    "content_mapper_importer_scoped_packages::standard_tsgo_content_mapper_matches_duplicate_package_identities",
    "content_mapper_tsgo_cli::standard_tsgo_checks_vue_project_and_emits_consumable_declarations",
    "content_mapper_tsgo_cli::reported_dynamic_targets::originals_and_error_repair_restore_keep_component_target_types",
    "content_mapper_tsgo_watch::standard_tsgo_watch_enters_idle_with_authored_mapper_diagnostics",
    "content_mapper_tsgo_watch::standard_tsgo_watch_revalidates_authored_vue_edits_and_repairs",
    "content_mapper_tsgo_cli::listener_anchor_11657::checks_anchored_at_wrapping_parentheses_stay_reported",
  ]);
});

test("scheduled conformance always runs and retains the provider closure", () => {
  const workflow = parse(readRepoFile(".github/workflows/04-content-mapper-conformance.yml")) as {
    jobs: Record<string, { steps: Step[] }>;
  };
  const action = parse(
    readRepoFile(".github/actions/qualify-content-mapper-provider-closure/action.yml"),
  ) as { runs: { using: string; steps: Step[] } };
  const steps = workflow.jobs["exact-tsgo-project"].steps;
  const invocation = steps.find(
    (step) => step.uses === "./.github/actions/qualify-content-mapper-provider-closure",
  );
  const closure = action.runs.steps.find(
    (step) => step.name === "Qualify the complete provider closure",
  );
  const upload = steps.find(
    (step) => step.name === "Preserve whole owner calibration observations",
  );
  assert.equal(action.runs.using, "composite");
  assert.equal(invocation?.if, undefined);
  assert.equal(
    closure?.if,
    "${{ github.event.inputs['targeted-test'] != 'generic-body-error' && github.event.inputs['targeted-test'] != 'reported-library-components' }}",
  );
  assert.equal(closure?.shell, "bash");
  assert.equal(closure?.run, "node .x/support/compat/content-mapper/provider-closure.ts");
  assert.deepEqual(closure?.env, {
    VIZE_CONTENT_MAPPER_PROVIDER_CLOSURE_DIR:
      "${{ runner.temp }}/content-mapper-editor-stress/provider-closure",
    VIZE_TEST_CONTENT_MAPPER_TSGO: "${{ runner.temp }}/tsgo",
    VIZE_TEST_CONTENT_MAPPER_JAVASCRIPT_TSC:
      "${{ github.workspace }}/cli/npm/vize/node_modules/.bin/tsc",
    VIZE_TEST_CONTENT_MAPPER_VUE: "${{ github.workspace }}/cli/npm/vize/node_modules/vue",
    VIZE_TEST_REPORTED_DYNAMIC_TARGETS_PROVIDER_ROLE: "standard-go-d6-vue35",
    VIZE_TEST_REPORTED_DYNAMIC_TARGETS_REQUIRED: "1",
    VIZE_TEST_REPORTED_DYNAMIC_TARGETS_CAPTURE_DIR:
      "${{ runner.temp }}/content-mapper-editor-stress/provider-closure/dynamic-targets",
  });
  assert.match(upload?.with?.path ?? "", /content-mapper-editor-stress/u);
  assert.ok(steps.indexOf(invocation ?? {}) < steps.indexOf(upload ?? {}));
});

test("the JavaScript tsc package resolves from a pnpm shell-shim launcher", (t) => {
  const workspace = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "provider-closure-")));
  t.after(() => fs.rmSync(workspace, { recursive: true, force: true }));
  const modules = path.join(workspace, "node_modules");
  const tsc = path.join(modules, ".bin/tsc");
  fs.mkdirSync(path.dirname(tsc), { recursive: true });
  fs.mkdirSync(path.join(modules, "typescript"), { recursive: true });
  fs.writeFileSync(path.join(workspace, "package.json"), '{"private":true}\n');
  fs.writeFileSync(tsc, readToolingProgram("commands/content-mapper-provider-closure/tsc.sh"));
  fs.writeFileSync(
    path.join(modules, "typescript/package.json"),
    '{"name":"typescript","version":"6.0.3"}\n',
  );
  assert.equal(fs.lstatSync(tsc).isSymbolicLink(), false);
  assert.equal(typescriptPackageDirectory(tsc), path.join(modules, "typescript"));
  assert.notEqual(typescriptPackageDirectory(tsc), path.dirname(path.dirname(tsc)));
});

test("provider-closure evidence directories are valid artifact paths", () => {
  assert.deepEqual(
    providerClosureTests
      .map(closureTestDirectoryName)
      .filter((name) => /[":<>|*?\r\n]/u.test(name)),
    [],
  );
  assert.equal(
    closureTestDirectoryName(providerClosureTests[2], 2),
    "03-content_mapper_tsgo_cli--reported_dynamic_targets--originals_and_error_repair_restore_keep_component_target_types",
  );
});
