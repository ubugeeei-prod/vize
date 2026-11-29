import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { parse } from "yaml";
import { readAutomationPrograms } from "./support/automation-source.ts";

test("affected tooling retains whole named failures without admitting caches, binaries or other suites", () => {
  const action = parse(
    readAutomationPrograms(".github/actions/test-affected-tooling/action.yml"),
  ) as {
    runs: {
      steps: {
        name?: string;
        id?: string;
        if?: string;
        run?: string;
        uses?: string;
        with?: Record<string, string>;
        "continue-on-error"?: boolean;
      }[];
    };
  };
  const steps = action.runs.steps;
  const uploads = [
    "Retain complete LSP fix-history failures",
    "Retain complete named oracle observations",
  ].map((name) => {
    const upload = steps.find((step) => step.name === name);
    assert.ok(upload);
    assert.ok(steps.indexOf(upload) > steps.findIndex((step) => step.id === "tests"));
    assert.match(upload.if ?? "", /^\$\{\{ always\(\) && hashFiles\(/);
    assert.match(upload.uses ?? "", /^actions\/upload-artifact@[a-f0-9]{40}$/);
    assert.equal(upload.run, undefined);
    assert.equal(upload["continue-on-error"], undefined);
    assert.equal(upload.with?.["if-no-files-found"], "error");
    assert.equal(upload.with?.["retention-days"], 7);
    return upload;
  });
  const patterns = uploads.flatMap((upload) => upload.with!.path.trim().split("\n"));
  const admitted = (file: string) => patterns.some((pattern) => path.matchesGlob(file, pattern));
  for (const file of [
    "target/differential/lsp-history-failures.json",
    "target/differential/template-ref-global-admission/CustomConst/authored-inputs.json",
    "target/differential/template-ref-global-admission/CustomConst/lsp-version-1-whole-packet.json",
    "target/differential/fallthrough-listener-inputs/template-ref-admission-global-customconst-valid/Probe.vue",
    "target/differential/fallthrough-listener-inputs/template-ref-admission-global-customconst-valid/proofs.ts",
    "target/differential/fallthrough-listener-inputs/template-ref-admission-global-customconst-valid/process.json",
    "target/differential/fallthrough-listener-inputs/template-ref-admission-global-customconst-valid-vue/vue-tsc-providers.json",
    "target/differential/fallthrough-listener-inputs/css-module-absence/Empty.vue",
    "target/differential/fallthrough-listener-inputs/css-module-absence/vue-tsc-stdout.txt",
    "target/differential/fallthrough-listener-inputs/css-module-absence/vue-tsc-stderr.txt",
    "target/ci/vize.differential-build.json",
    "target/ci/vize.source-build.json",
    "target/ci/vize.source-use.json",
    "npm/native/.artifacts/native/build-token-receipt.json",
  ])
    assert.ok(admitted(file), `lost original packet or receipt: ${file}`);
  for (const file of [
    "target/differential/compiler-default.json",
    "target/differential/fallthrough-listener-inputs/unrelated/Probe.vue",
    "target/differential/fallthrough-listener-inputs/css-module-absence/node_modules/vue/package.json",
    "target/differential/fallthrough-listener-inputs/css-module-absence/.cache/entry.json",
    "target/differential/fallthrough-listener-inputs/css-module-absence/environment.json",
    "target/differential/fallthrough-listener-inputs/css-module-absence/vize",
    "target/differential/fallthrough-listener-inputs/template-ref-admission-global-customconst-valid/tsgo",
    "target/differential/template-ref-global-admission/CustomConst/node_modules/vue/package.json",
    "npm/native/.artifacts/native/vize.node",
  ])
    assert.ok(!admitted(file), `unrelated payload admitted: ${file}`);
  const tests = steps.find((step) => step.id === "tests");
  assert.equal(tests?.["continue-on-error"], undefined);
  const cases = steps.find((step) => step.name === "Upload tooling test cases");
  assert.equal(cases?.with?.path, "${{ runner.temp }}/test-cases-tooling-${{ inputs.shard }}.json");
});
