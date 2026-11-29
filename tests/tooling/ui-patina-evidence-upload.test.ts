import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { requiredUiConformance } from "./support/ui-conformance-contract.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const workflow = parse(
  fs.readFileSync(path.join(root, ".github/workflows/pr-js-checks.yml"), "utf8"),
);
const steps = workflow.jobs["pr-js-package-conformance"].steps;
const name = "Retain UI Patina failure inputs and actual worker native use";
test("only the original UI conformance step enables the opt-in after owned cleanup", () => {
  const opt = steps.filter((step: any) => step.env?.VIZE_PATINA_FAILURE_EVIDENCE_DIR);
  assert.equal(opt.length, 1);
  assert.equal(opt[0].name, "Check UI package conformance");
  assert.equal(
    opt[0].run,
    '. "${{ env.VIZE_CI_FILES }}/activate-ui-patina-input-evidence-and-check.sh"',
  );
  assert.equal(
    opt[0].env.VIZE_PATINA_FAILURE_EVIDENCE_DIR,
    "${{ runner.temp }}/ui-patina-failure-inputs",
  );
  const clear = steps.findIndex(
    (step: any) => step.name === "Clear only prior UI Patina input evidence",
  );
  const cache = steps.findIndex(
    (step: any) => step.uses === "./.github/actions/setup-rust-sticky-cache",
  );
  assert.notEqual(cache, -1);
  assert.ok(cache < clear && clear < steps.indexOf(opt[0]));
  assert.equal(steps[clear].if, opt[0].if);
  assert.equal(
    workflow.jobs["pr-js-package-conformance"].env.VIZE_PATINA_FAILURE_EVIDENCE_DIR,
    undefined,
  );
});

test("always upload selects only exact owned packets and this job source/outcome receipts", () => {
  const upload = steps.find((step: any) => step.name === name);
  assert.equal(
    upload.if,
    "${{ always() && inputs.run-js && matrix.surface == 'ui' && fromJSON(inputs.js-plan).conformance.ui }}",
  );
  assert.deepEqual(upload.with.path.trim().split("\n"), [
    "${{ runner.temp }}/ui-patina-failure-inputs/activation.json",
    "${{ runner.temp }}/ui-patina-failure-inputs/session-*-*.json",
    "${{ runner.temp }}/ui-patina-failure-inputs/worker-*-roster.json",
    "${{ runner.temp }}/ui-patina-failure-inputs/worker-*-native-use.json",
    "${{ runner.temp }}/ui-patina-failure-inputs/shard-*/stdout.txt",
    "${{ runner.temp }}/ui-patina-failure-inputs/shard-*/stderr.txt",
    "${{ runner.temp }}/ui-patina-failure-inputs/shard-*/result.json",
    "${{ runner.temp }}/js-native-fault-evidence-${{ github.run_id }}-${{ github.run_attempt }}-${{ github.job }}/source-before.json",
    "${{ runner.temp }}/js-native-fault-evidence-${{ github.run_id }}-${{ github.run_attempt }}-${{ github.job }}/source-after.json",
    "${{ runner.temp }}/js-native-fault-evidence-${{ github.run_id }}-${{ github.run_attempt }}-${{ github.job }}/outcome.json",
  ]);
  assert.equal(upload.with["if-no-files-found"], "warn");
});

test("the real generated cleanup removes only the fresh owned directory", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "ui-evidence-cleanup-"));
  const owned = path.join(directory, "ui-patina-failure-inputs");
  const sibling = path.join(directory, "unrelated-evidence");
  fs.mkdirSync(owned);
  fs.mkdirSync(sibling);
  fs.writeFileSync(path.join(owned, "stale.json"), "old");
  fs.writeFileSync(path.join(sibling, "keep.json"), "keep");
  try {
    const script = path.join(
      root,
      ".github/scripts/workflows/pr-js-checks/clear-ui-patina-input-evidence.sh",
    );
    const result = spawnSync("bash", [script], {
      env: { ...process.env, RUNNER_TEMP: directory },
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(fs.existsSync(owned), false);
    assert.equal(fs.readFileSync(path.join(sibling, "keep.json"), "utf8"), "keep");
    const env = { ...process.env };
    delete env.RUNNER_TEMP;
    assert.notEqual(spawnSync("bash", [script], { env }).status, 0);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("the closed UI command contract admits only the exact private activation key", () => {
  const job = workflow.jobs["pr-js-package-conformance"];
  assert.equal(requiredUiConformance(job).length, 2);
  for (const env of [
    undefined,
    {},
    { VIZE_PATINA_FAILURE_EVIDENCE_DIR: "wrong" },
    {
      VIZE_PATINA_FAILURE_EVIDENCE_DIR: "${{ runner.temp }}/ui-patina-failure-inputs",
      VIZE_UNRELATED_EVIDENCE: "must-not-forward",
    },
  ]) {
    const changed = structuredClone(job);
    changed.steps.find((step: any) => step.name === "Check UI package conformance").env = env;
    assert.throws(() => requiredUiConformance(changed), { code: "ERR_ASSERTION" });
  }
});

test("both exact canonical UI spellings preserve the same closed driver, and altered bodies fail", () => {
  const job = workflow.jobs["pr-js-package-conformance"];
  const commands =
    "node npm/ui/scripts/source-quality/evidence-activation.ts\nnode .github/actions/test-js-packages-with-history/native-fault-evidence.ts --ui-conformance\n";
  const materialized = structuredClone(job);
  materialized.steps.find((step: any) => step.name === "Check UI package conformance").run =
    commands;
  assert.deepEqual(requiredUiConformance(materialized), requiredUiConformance(job));
  for (const run of [
    '. "${{ env.VIZE_CI_FILES }}/unknown.sh"',
    commands.trimEnd(),
    commands + "\n",
    "echo unreviewed\n" + commands,
    commands.replace("--ui-conformance", "--different-workload"),
    commands.slice(commands.indexOf("\n") + 1),
  ]) {
    const changed = structuredClone(job);
    changed.steps.find((step: any) => step.name === "Check UI package conformance").run = run;
    assert.throws(() => requiredUiConformance(changed), { code: "ERR_ASSERTION" });
  }
});
