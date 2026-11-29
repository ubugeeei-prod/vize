import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { parse } from "yaml";
import { automationShellPath, readAutomationPrograms } from "./support/automation-source.ts";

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
    "Retain complete ecosystem producer qualification",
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
    "target/differential/ecosystem-producer-qualification/receipt.json",
    "target/differential/template-ref-global-admission/CustomConst/authored-inputs.json",
    "target/differential/template-ref-global-admission/CustomConst/lsp-version-1-whole-packet.json",
    "target/differential/fallthrough-listener-inputs/template-ref-admission-global-customconst-valid/Probe.vue",
    "target/differential/fallthrough-listener-inputs/template-ref-admission-global-customconst-valid/proofs.ts",
    "target/differential/fallthrough-listener-inputs/template-ref-admission-global-customconst-valid/process.json",
    "target/differential/fallthrough-listener-inputs/template-ref-admission-global-customconst-valid-vue/vue-tsc-providers.json",
    "target/differential/fallthrough-listener-inputs/css-module-absence/Empty.vue",
    "target/differential/fallthrough-listener-inputs/css-module-absence/vue-tsc-stdout.txt",
    "target/differential/fallthrough-listener-inputs/css-module-absence/vue-tsc-stderr.txt",
    "target/differential/fallthrough-listener-inputs/template-ref-admission-global-customfunction-valid-vue/vue-tsc-lifecycle.json",
    "target/differential/fallthrough-listener-inputs/template-ref-admission-global-customfunction-valid-vue/vue-tsc-proc-samples.jsonl",
    "target/differential/fallthrough-listener-inputs/css-module-absence/vue-tsc-lifecycle.json",
    "target/differential/fallthrough-listener-inputs/css-module-absence/vue-tsc-proc-samples.jsonl",
    "target/ci/vize.differential-build.json",
    "target/ci/vize.source-build.json",
    "target/ci/vize.source-use.json",
    "npm/native/.artifacts/native/build-token-receipt.json",
  ])
    assert.ok(admitted(file), `lost original packet or receipt: ${file}`);
  for (const file of [
    "target/differential/compiler-default.json",
    "target/differential/ecosystem-producer-qualification/node_modules/package.json",
    "target/differential/ecosystem-producer-qualification/vize.node",
    "target/differential/fallthrough-listener-inputs/unrelated/Probe.vue",
    "target/differential/fallthrough-listener-inputs/unrelated/vue-tsc-lifecycle.json",
    "target/differential/fallthrough-listener-inputs/unrelated/vue-tsc-proc-samples.jsonl",
    "target/differential/fallthrough-listener-inputs/css-module-absence/vue-tsc-lifecycle.json.pending",
    "target/differential/fallthrough-listener-inputs/template-ref-admission-global-customfunction-valid-vue/vue-tsc-proc-samples.jsonl.pending",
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

test("a restored sticky target cannot relabel a prior observation or remove other evidence", () => {
  const action = parse(
    readAutomationPrograms(".github/actions/test-affected-tooling/action.yml"),
  ) as {
    runs: { steps: { name?: string; id?: string; if?: string; run?: string }[] };
  };
  const steps = action.runs.steps;
  const clear = steps.find((step) => step.name === "Clear prior named LSP and oracle observations");
  assert.ok(clear?.run);
  assert.equal(clear.if, "${{ always() }}");
  assert.ok(steps.indexOf(clear) < steps.findIndex((step) => step.id === "tests"));
  const ecosystem = steps.find(
    (step) => step.name === "Clear prior ecosystem producer observation",
  );
  assert.ok(ecosystem?.run);
  assert.equal(ecosystem.if, "${{ always() }}");
  assert.ok(steps.indexOf(ecosystem) < steps.findIndex((step) => step.id === "tests"));
  assert.equal(
    ecosystem.run,
    "rm -f -- target/differential/ecosystem-producer-qualification/receipt.json",
  );
  const [ecosystemCommand, ...ecosystemArgs] = ecosystem.run.split(" ");
  assert.ok(ecosystemCommand);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "lsp-oracle-capture-freshness-"));
  const stale = [
    "target/differential/lsp-history-failures.json",
    "target/differential/ecosystem-producer-qualification/receipt.json",
    "target/differential/template-ref-global-admission/CustomConst/authored-inputs.json",
    "target/differential/fallthrough-listener-inputs/template-ref-admission-global-customconst-valid/process.json",
    "target/differential/fallthrough-listener-inputs/css-module-absence/vue-tsc-process.json",
    "target/differential/fallthrough-listener-inputs/css-module-absence/vue-tsc-lifecycle.json",
    "target/differential/fallthrough-listener-inputs/template-ref-admission-global-customconst-valid-vue/vue-tsc-proc-samples.jsonl",
  ];
  const preserved = [
    "target/differential/ecosystem-producer-qualification/other.json",
    "target/ci/vize.source-build.json",
    "target/ci/vize.differential-build.json",
    "npm/native/.artifacts/native/build-token-receipt.json",
    "target/differential/compiler-default.json",
    "target/differential/fallthrough-listener-inputs/unrelated/process.json",
  ];
  try {
    for (const relative of [...stale, ...preserved]) {
      fs.mkdirSync(path.dirname(path.join(directory, relative)), { recursive: true });
      fs.writeFileSync(path.join(directory, relative), relative);
    }
    const script = automationShellPath(clear.run);
    for (let run = 0; run < 2; run++) {
      const result = spawnSync("bash", ["-euo", "pipefail", script], {
        cwd: directory,
        encoding: "utf8",
      });
      assert.equal(result.status, 0, result.stderr);
      const ecosystemResult = spawnSync(ecosystemCommand, ecosystemArgs, {
        cwd: directory,
        encoding: "utf8",
      });
      assert.equal(ecosystemResult.status, 0, ecosystemResult.stderr);
      for (const relative of stale) assert.ok(!fs.existsSync(path.join(directory, relative)));
      for (const relative of preserved)
        assert.equal(fs.readFileSync(path.join(directory, relative), "utf8"), relative);
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
