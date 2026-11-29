import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parse } from "yaml";
import { requiredUiConformance } from "./support/ui-conformance-contract.ts";

interface Step {
  name?: string;
  if?: string;
  run?: string;
  uses?: string;
  env?: Record<string, string>;
  with?: Record<string, string | number>;
  "continue-on-error"?: boolean;
}

interface ConformanceJob {
  steps: Step[];
  strategy: { matrix: { surface: string[] }; "fail-fast": boolean };
  "timeout-minutes": number;
  env: Record<string, string>;
}

const selected =
  "${{ inputs.run-js && matrix.surface == 'ui' && fromJSON(inputs.js-plan).conformance.ui }}";
const retained =
  "${{ !cancelled() && inputs.run-js && matrix.surface == 'ui' && fromJSON(inputs.js-plan).conformance.ui }}";
const workflow = parse(
  readFileSync(new URL("../../.github/workflows/pr-js-checks.yml", import.meta.url), "utf8"),
) as { jobs: Record<string, ConformanceJob> };
const job = workflow.jobs["pr-js-package-conformance"];
assert.ok(job);

function exactStep(steps: Step[], name: string): Step {
  const matches = steps.filter((step) => step.name === name);
  assert.equal(matches.length, 1, `Expected one ${name} step`);
  assert.ok(matches[0]);
  return matches[0];
}

function uiObservation(steps: Step[]) {
  const run = exactStep(steps, "Check UI package conformance");
  const upload = exactStep(steps, "Preserve UI conformance native fault diagnostics");
  requiredUiConformance({ steps });
  const inputs = exactStep(steps, "Retain UI Patina failure inputs and actual worker native use");
  assert.deepEqual(inputs, {
    name: "Retain UI Patina failure inputs and actual worker native use",
    if: "${{ always() && inputs.run-js && matrix.surface == 'ui' && fromJSON(inputs.js-plan).conformance.ui }}",
    uses: "actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a",
    with: {
      name: "ui-patina-inputs-${{ github.sha }}-${{ github.run_id }}-${{ github.run_attempt }}",
      path:
        [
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
        ].join("\n") + "\n",
      "if-no-files-found": "warn",
      "retention-days": 14,
    },
  });
  assert.deepEqual(upload, {
    name: "Preserve UI conformance native fault diagnostics",
    if: retained,
    uses: "actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a",
    with: {
      name: "ui-native-fault-${{ github.sha }}-${{ github.run_id }}-${{ github.run_attempt }}",
      path: "${{ runner.temp }}/js-native-fault-evidence-*/**/*.json",
      "if-no-files-found": "warn",
      "retention-days": 14,
    },
  });
  const css = exactStep(steps, "Verify whole source CSS API maps with the built native image");
  assert.equal(steps.indexOf(inputs), steps.indexOf(run) + 1);
  assert.equal(steps.indexOf(css), steps.indexOf(inputs) + 1);
  assert.equal(steps.indexOf(upload), steps.indexOf(css) + 1);
}

void test("UI conformance uses one closed observer route and retains only bounded JSON on failure", () => {
  requiredUiConformance(job);
  uiObservation(job.steps);
  assert.deepEqual(job.strategy.matrix.surface, ["fresco", "ui"]);
  assert.equal(job.strategy["fail-fast"], false);
  assert.equal(job["timeout-minutes"], 35);
  assert.deepEqual(job.env, {
    NODE_OPTIONS: "--disable-warning=DEP0040 --disable-warning=DEP0169",
    CARGO_BUILD_JOBS: "12",
    TEST_CASES_JOB: "PR package conformance (${{ matrix.surface }})",
    VIZE_TEST_CASES: "test-cases-js-conformance-${{ matrix.surface }}.json",
  });
  assert.deepEqual(
    exactStep(job.steps, "Verify whole source CSS API maps with the built native image"),
    {
      name: "Verify whole source CSS API maps with the built native image",
      if: selected,
      env: { VIZE_CSS_MAP_REQUIRE_SOURCE: "1", VIZE_CSS_MAP_SOURCE_SHA: "${{ github.sha }}" },
      run: "node --test tests/native/css-compile-source-maps.mjs tests/native/css-v-bind-source-maps.mjs",
    },
  );
});

void test("required UI source guards reject reordered, omitted, altered and additional phases", () => {
  for (const phases of [
    [
      { name: "ui-check", command: ["vp", "run", "--filter", "./npm/ui", "check"] },
      { name: "native-build", command: ["vp", "run", "--filter", "./npm/native", "build:ci"] },
    ],
    [{ name: "ui-check", command: ["vp", "run", "--filter", "./npm/ui", "check"] }],
    [
      { name: "native-build", command: ["vp", "run", "--filter", "./npm/native", "build"] },
      { name: "ui-check", command: ["vp", "run", "--filter", "./npm/ui", "check"] },
    ],
    [
      { name: "native-build", command: ["vp", "run", "--filter", "./npm/native", "build:ci"] },
      { name: "ui-check", command: ["vp", "run", "--filter", "./npm/ui", "check"] },
      { name: "extra", command: ["true"] },
    ],
  ])
    assert.throws(() => requiredUiConformance(job, phases), assert.AssertionError);
});

function evidenceFields(steps: Step[]): Record<string, string | number> {
  const fields = exactStep(steps, "Preserve UI conformance native fault diagnostics").with;
  assert.ok(fields);
  return fields;
}

const mutations: Array<(steps: Step[]) => void> = [
  (steps) => {
    exactStep(steps, "Retain UI Patina failure inputs and actual worker native use").if = selected;
  },
  (steps) => {
    const upload = exactStep(steps, "Retain UI Patina failure inputs and actual worker native use");
    assert.ok(upload.with);
    upload.with.path += "\n**/*.node";
  },
  (steps) => {
    const upload = exactStep(steps, "Retain UI Patina failure inputs and actual worker native use");
    assert.ok(upload.with);
    upload.with.path = String(upload.with.path).replace("activation.json", "unknown.json");
  },
  (steps) => {
    const upload = exactStep(steps, "Retain UI Patina failure inputs and actual worker native use");
    assert.ok(upload.with);
    upload.with["retention-days"] = 13;
  },
  (steps) => {
    const upload = exactStep(steps, "Retain UI Patina failure inputs and actual worker native use");
    assert.ok(upload.with);
    upload.with["unreviewed-field"] = "unreviewed";
  },
  (steps) => {
    const upload = exactStep(steps, "Retain UI Patina failure inputs and actual worker native use");
    steps.splice(steps.indexOf(upload), 1);
    const css = exactStep(steps, "Verify whole source CSS API maps with the built native image");
    steps.splice(steps.indexOf(css) + 1, 0, upload);
  },
  (steps) => {
    const upload = exactStep(steps, "Retain UI Patina failure inputs and actual worker native use");
    steps.splice(steps.indexOf(upload), 1);
  },
  (steps) => {
    const upload = exactStep(steps, "Preserve UI conformance native fault diagnostics");
    steps.splice(steps.indexOf(upload), 1);
    steps.splice(steps.indexOf(exactStep(steps, "Check UI package conformance")) + 1, 0, upload);
  },
  (steps) => {
    exactStep(steps, "Check UI package conformance").run = "vp run --filter './npm/ui' check";
  },
  (steps) => {
    exactStep(steps, "Check UI package conformance").env = { RUST_MIN_STACK: "16777216" };
  },
  (steps) => {
    exactStep(steps, "Check UI package conformance")["continue-on-error"] = true;
  },
  (steps) => {
    exactStep(steps, "Check UI package conformance").if = "${{ inputs.run-js }}";
  },
  (steps) => {
    exactStep(steps, "Preserve UI conformance native fault diagnostics").if = selected;
  },
  (steps) => {
    evidenceFields(steps).path += "\n**/*.node";
  },
  (steps) => {
    evidenceFields(steps)["if-no-files-found"] = "error";
  },
  (steps) => {
    steps.push(structuredClone(exactStep(steps, "Check UI package conformance")));
  },
  (steps) => {
    steps.splice(
      steps.indexOf(exactStep(steps, "Preserve UI conformance native fault diagnostics")),
      1,
    );
  },
  (steps) => {
    const upload = exactStep(steps, "Preserve UI conformance native fault diagnostics");
    steps.splice(steps.indexOf(upload), 1);
    steps.push(upload);
  },
];

void test("UI caller controls reject command, environment, status, selector and evidence regressions", () => {
  for (const mutate of mutations) {
    const steps = structuredClone(job.steps);
    mutate(steps);
    assert.throws(() => uiObservation(steps), assert.AssertionError);
  }
});

function independentSourceTail(steps: Step[]): void {
  const cssRaw = exactStep(steps, "Retain every actual CSS API result and source identity");
  const source = exactStep(
    steps,
    "Verify packaged direct-child props with source native on Node 22",
  );
  const sourceRaw = exactStep(steps, "Retain source reporter archives and whole outcomes");
  assert.ok(
    steps.indexOf(cssRaw) >
      steps.indexOf(exactStep(steps, "Preserve UI conformance native fault diagnostics")),
  );
  assert.equal(steps.indexOf(source), steps.indexOf(cssRaw) + 1);
  assert.equal(steps.indexOf(sourceRaw), steps.indexOf(source) + 1);
}

void test("independent source reporter phases follow retained UI and CSS evidence", () => {
  independentSourceTail(job.steps);
  for (const name of [
    "Verify packaged direct-child props with source native on Node 22",
    "Retain source reporter archives and whole outcomes",
  ]) {
    const omitted = structuredClone(job.steps);
    omitted.splice(omitted.indexOf(exactStep(omitted, name)), 1);
    assert.throws(() => independentSourceTail(omitted), assert.AssertionError);
    const duplicated = structuredClone(job.steps);
    duplicated.push(structuredClone(exactStep(duplicated, name)));
    assert.throws(() => independentSourceTail(duplicated), assert.AssertionError);
    const reordered = structuredClone(job.steps);
    const phase = exactStep(reordered, name);
    reordered.splice(reordered.indexOf(phase), 1);
    reordered.unshift(phase);
    assert.throws(() => independentSourceTail(reordered), assert.AssertionError);
  }
});
