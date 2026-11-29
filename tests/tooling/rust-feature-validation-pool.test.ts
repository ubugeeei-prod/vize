import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { parse } from "yaml";

import { generatedBody } from "../../tools/support/ci/generated-header.ts";
import {
  allRustFeatureRows,
  rustFeatureLaneInputs,
  rustFeatureRow,
  selectRustFeatureRows,
} from "../../tools/support/ci/rust-feature-tests.ts";
import { rustFeatureJobRows } from "../../tools/support/ci/rust-feature-batches.ts";

const owner = ".github/workflows/pr-rust-products.yml";
const read = (file: string) => readFileSync(new URL("../../" + file, import.meta.url));
const current = read(owner).toString("utf8");
const linuxLogical = "blacksmith-32vcpu-ubuntu-2404";
const linuxActual = "blacksmith-16vcpu-ubuntu-2404";
const windows = "blacksmith-32vcpu-windows-2025";
const selector =
  "${{ matrix.runner == 'blacksmith-32vcpu-ubuntu-2404' && 'blacksmith-16vcpu-ubuntu-2404' || matrix.runner }}";
const after = `    runs-on: ${selector}\n`;
const before = "    runs-on: ${{ matrix.runner }}\n";
const featureHeader = "  rust-feature-tests:\n";
const reportHeader = "  rust-product-report:\n";
const digest = (source: Buffer) => createHash("sha256").update(generatedBody(source)).digest("hex");

type FeatureJob = {
  "runs-on": string;
  "timeout-minutes": number;
  strategy: { "fail-fast": boolean; matrix: string };
  env: Record<string, string>;
};

const cohortHeader = "  pr-rust-shard:\n";
const captureKey = "VIZE_IMPORTED_RAW_CAPTURE:";
const captureLine =
  "          VIZE_IMPORTED_RAW_CAPTURE: ${{ github.workspace }}/target/nextest/${{ env.NEXTEST_PROFILE }}/imported-raw-callback/${{ github.run_id }}-${{ github.run_attempt }}-${{ matrix.cohort }}\n";
const captureStep = [
  "      - name: Build and run the affected Rust test cohort",
  "        id: cohort",
  "        # Preserve affected package feature unification; the shared cohort",
  "        # registry partitions test binaries by their actual product surface.",
  "        env:",
  "          VIZE_MOUNTED_RUNTIME_PRODUCER_EVIDENCE: ${{ runner.temp }}/mounted-runtime-producer-failures",
  '          VIZE_MOUNTED_RUNTIME_PRODUCER_EVIDENCE_FAILURES_ONLY: "1"',
  "          VIZE_IMPORTED_RAW_CAPTURE: ${{ github.workspace }}/target/nextest/${{ env.NEXTEST_PROFILE }}/imported-raw-callback/${{ github.run_id }}-${{ github.run_attempt }}-${{ matrix.cohort }}",
  '        run: . "${{ env.VIZE_CI_FILES }}/build-and-run-the-affected-rust-test-cohort.sh"',
  "",
].join("\n");

/** Reverse only the reviewed capture field in its complete owned cohort step. */
function requireImportedRawCapture(source: string): string {
  assert.equal(source.split(cohortHeader).length, 2, "one Rust shard owner");
  assert.equal(source.split(featureHeader).length, 2, "one following feature job");
  assert.equal(source.split(captureKey).length, 2, "one imported raw capture field");
  const start = source.indexOf(cohortHeader);
  const end = source.indexOf(featureHeader);
  assert.ok(start < end, "Rust shard precedes feature job");
  const job = source.slice(start, end);
  assert.equal(job.split(captureStep).length, 2, "one exact capture env, step id and command");
  const originalStep = captureStep.replace(captureLine, "");
  return source.slice(0, start) + job.replace(captureStep, originalStep) + source.slice(end);
}

/** Reverse the reviewed capture field and selector; all other workflow bytes retain authority. */
function requireFeaturePoolSuccessor(source: string): FeatureJob {
  assert.equal(source.split(featureHeader).length, 2, "one feature job");
  assert.equal(source.split(reportHeader).length, 2, "one product report");
  const start = source.indexOf(featureHeader);
  const end = source.indexOf(reportHeader);
  assert.ok(start < end, "feature job precedes its report");
  const job = source.slice(start, end);
  assert.equal(job.split(after).length, 2, "one exact source-only execution mapping");
  const original = requireImportedRawCapture(
    source.slice(0, start) + job.replace(after, before) + source.slice(end),
  );
  assert.equal(
    digest(Buffer.from(original)),
    "00ad9881c85c59b013c2424c854ce8e72dcb521def563cf538ff031d9fd78647",
    "commands, selection, gates, profiles, environment and evidence stay unchanged",
  );
  return (parse(source) as { jobs: Record<string, FeatureJob> }).jobs["rust-feature-tests"]!;
}

const actualRunner = (expression: string, logicalRunner: unknown): unknown =>
  runInNewContext(expression.slice(3, -2), { matrix: { runner: logicalRunner } }, { timeout: 100 });

void test("current Linux16 feature rows and historical Linux32 execute on actual16 with original job bytes preserved", () => {
  const job = requireFeaturePoolSuccessor(current);
  assert.equal(job["runs-on"], selector);
  assert.equal(job["timeout-minutes"], 45);
  assert.deepEqual(job.strategy, {
    "fail-fast": false,
    matrix: "${{ fromJSON(inputs.rust-plan).featureMatrix }}",
  });
  assert.deepEqual(job.env, {
    CARGO_BUILD_JOBS: "24",
    CARGO_INCREMENTAL: "0",
    NODE_OPTIONS: "--disable-warning=DEP0040 --disable-warning=DEP0169",
    ROWS: "${{ matrix.rows }}",
  });
  assert.equal(actualRunner(job["runs-on"], linuxLogical), linuxActual);
  const matrix = allRustFeatureRows();
  const original = structuredClone(matrix);
  for (const { rows, runner } of matrix.include) {
    const platforms = rustFeatureJobRows(rows).map((id) => rustFeatureRow(id).windows === true);
    assert.deepEqual(
      platforms,
      platforms.map(() => platforms[0]),
    );
    assert.equal(runner, platforms[0] ? windows : linuxActual, rows);
    assert.equal(actualRunner(job["runs-on"], runner), platforms[0] ? windows : linuxActual, rows);
  }
  assert.deepEqual(matrix, original, "execution mapping does not mutate planner rows or order");
  assert.equal(rustFeatureLaneInputs.includes(owner), true);
  assert.deepEqual(selectRustFeatureRows([owner], []), original, "this CI edit selects every row");
});

void test("only the exact logical Linux32 label moves; Windows and unknown labels remain literal", () => {
  const job = requireFeaturePoolSuccessor(current);
  for (const label of [
    linuxActual,
    windows,
    "ubuntu-24.04",
    "blacksmith-4vcpu-ubuntu-2404",
    "unknown",
    "",
    null,
    undefined,
  ])
    assert.equal(actualRunner(job["runs-on"], label), label);
});

void test("scheduled and manual full feature qualification retain their complete original workflow bytes", () => {
  assert.equal(
    digest(read(".github/workflows/01-rust-feature-tests.yml")),
    "ffee982e91d45f8d070cdad5d90bed419cb46639dc0dec0ccbb9e5bf72057ecd",
  );
});

const replacements: Array<[string, string, string, boolean?]> = [
  ["missing feature job", featureHeader, "  missing-feature-job:\n"],
  ["missing report", reportHeader, "  missing-product-report:\n", true],
  ["missing selector", after, ""],
  ["duplicate selector", after, after + after],
  ["unconditional16", selector, linuxActual],
  ["Windows migration", selector, selector.replace(linuxLogical, windows)],
  ["unknown comparison", selector, selector.replace(" == ", " != ")],
  [
    "unknown actual target",
    selector,
    selector.replace(linuxActual, "blacksmith-4vcpu-ubuntu-2404"),
  ],
  ["hosted actual target", selector, selector.replace(linuxActual, "ubuntu-24.04")],
  ["unknown fallback", selector, selector.replace("|| matrix.runner", "|| 'ubuntu-24.04'")],
  [
    "skipped feature tests",
    "if: ${{ inputs.run-rust && fromJSON(inputs.rust-plan).featureTests }}",
    "if: ${{ false }}",
  ],
  [
    "ignored failures",
    "    timeout-minutes: 45\n",
    "    timeout-minutes: 45\n    continue-on-error: true\n",
  ],
  ["changed timeout", "    timeout-minutes: 45\n", "    timeout-minutes: 44\n"],
  ["changed build jobs", '      CARGO_BUILD_JOBS: "24"', '      CARGO_BUILD_JOBS: "12"'],
  [
    "changed matrix",
    "fromJSON(inputs.rust-plan).featureMatrix",
    "fromJSON(inputs.rust-plan).testMatrix",
  ],
  ["reduced row arguments", "      ROWS: ${{ matrix.rows }}", '      ROWS: ""'],
  [
    "changed row command",
    'run: node tools/ci/commands/rust-feature-tests.ts run "$ROWS"',
    'run: node tools/ci/commands/rust-feature-tests.ts run "profile-allocations"',
  ],
  [
    "unlocked installation",
    "vp install --frozen-lockfile --prefer-offline",
    "vp install --prefer-offline",
  ],
  ["changed Rust toolchain", "toolchain: 1.100.0", "toolchain: 1.99.1"],
  ["changed cache", "key: rust-feature-tests\n", "key: unreviewed-feature-tests\n"],
  [
    "changed action pin",
    "actions/checkout@de0fac2e4500dabe0009e67214ff5f5447ce83dd",
    "actions/checkout@0000000000000000000000000000000000000000",
  ],
  [
    "reduced report needs",
    "needs: [pr-rust-shard, rust-feature-tests]",
    "needs: [pr-rust-shard]",
    true,
  ],
  ["weakened full profile", "'full' || 'pr'", "'pr' || 'pr'", true],
  ["changed artifact retention", "retention-days: 7", "retention-days: 1", true],
  ["unrelated permission", "contents: read", "contents: write", true],
];

for (const [name, from, to, wholeWorkflow = false] of replacements)
  void test("feature pool custody refuses " + name, () => {
    const start = current.indexOf(featureHeader);
    const end = current.indexOf(reportHeader);
    const original = wholeWorkflow ? current : current.slice(start, end);
    const altered = original.replace(from, to);
    assert.notEqual(altered, original, "negative control names actual source bytes");
    const changed = wholeWorkflow
      ? altered
      : current.slice(0, start) + altered + current.slice(end);
    assert.throws(() => requireFeaturePoolSuccessor(changed), { code: "ERR_ASSERTION" });
  });

void test("feature pool custody refuses job duplication, relocation and unrelated extra fields", () => {
  const start = current.indexOf(featureHeader);
  const end = current.indexOf(reportHeader);
  const job = current.slice(start, end);
  for (const changed of [
    current + "\n" + job,
    current.slice(0, start) + current.slice(end) + job,
    current + "\n# unreviewed workflow revision\n",
  ])
    assert.throws(() => requireFeaturePoolSuccessor(changed), { code: "ERR_ASSERTION" });
});

const captureReplacements: Array<[string, string, string]> = [
  ["missing capture", captureLine, ""],
  ["duplicate capture", captureLine, captureLine + captureLine],
  ["wrong capture key", captureKey, "VIZE_OTHER_RAW_CAPTURE:"],
  ["wrong workspace", captureLine, captureLine.replace("github.workspace", "runner.temp")],
  ["wrong profile", captureLine, captureLine.replace("env.NEXTEST_PROFILE", "env.OTHER_PROFILE")],
  ["wrong path", captureLine, captureLine.replace("imported-raw-callback", "other-callback")],
  ["missing run id", captureLine, captureLine.replace("${{ github.run_id }}-", "")],
  ["wrong run id", captureLine, captureLine.replace("github.run_id", "github.run_number")],
  ["missing run attempt", captureLine, captureLine.replace("-${{ github.run_attempt }}", "")],
  [
    "wrong run attempt",
    captureLine,
    captureLine.replace("github.run_attempt", "github.run_number"),
  ],
  ["missing cohort", captureLine, captureLine.replace("-${{ matrix.cohort }}", "")],
  ["wrong cohort", captureLine, captureLine.replace("matrix.cohort", "matrix.name")],
  ["wrong shard owner", cohortHeader, "  unreviewed-rust-shard:\n"],
  ["duplicate shard owner", cohortHeader, cohortHeader + cohortHeader],
  [
    "wrong cohort step name",
    "- name: Build and run the affected Rust test cohort",
    "- name: Run another cohort",
  ],
  ["wrong cohort step id", "        id: cohort\n", "        id: another-cohort\n"],
  ["capture in step with", captureStep, captureStep.replace("        env:\n", "        with:\n")],
  [
    "wrong cohort command",
    "build-and-run-the-affected-rust-test-cohort.sh",
    "run-unreviewed-cohort.sh",
  ],
];

for (const [name, from, to] of captureReplacements)
  void test("feature pool custody refuses " + name, () => {
    const changed = current.replace(from, to);
    assert.notEqual(changed, current, "negative control names actual source bytes");
    assert.throws(() => requireFeaturePoolSuccessor(changed), { code: "ERR_ASSERTION" });
  });

void test("capture cannot move to another step's with mapping or feature environment", () => {
  const withoutCapture = current.replace(captureLine, "");
  assert.notEqual(withoutCapture, current);
  const toolchain = '          toolchain: "1.100.0"\n';
  const featureEnv = "      ROWS: ${{ matrix.rows }}\n";
  assert.equal(withoutCapture.split(toolchain).length, 2);
  assert.equal(withoutCapture.split(featureEnv).length, 2);
  for (const changed of [
    withoutCapture.replace(toolchain, toolchain + captureLine),
    withoutCapture.replace(featureEnv, featureEnv + captureLine.slice(4)),
  ]) {
    assert.notEqual(changed, withoutCapture);
    assert.throws(() => requireFeaturePoolSuccessor(changed), { code: "ERR_ASSERTION" });
  }
});
