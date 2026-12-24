import {
  requireResultOutputs,
  withoutResultOutputs,
  requireComposedGate,
} from "./support/composed-report-contract.ts";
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
import { withoutDeclarationEvidence } from "./support/declaration-evidence-successor.ts";
import { withoutReceiptRetention } from "./support/receipt-retention-successor.ts";

const owner = ".github/workflows/pr-rust-products.yml";
const read = (file: string) => readFileSync(new URL("../../" + file, import.meta.url));
const current = read(owner).toString("utf8");
const linuxLogical = "blacksmith-32vcpu-ubuntu-2404";
const linuxActual = "blacksmith-16vcpu-ubuntu-2404";
const windows = "blacksmith-32vcpu-windows-2025";
const windowsRow = "windows-project-paths";
const selector =
  "${{ matrix.runner == 'blacksmith-32vcpu-ubuntu-2404' && 'blacksmith-16vcpu-ubuntu-2404' || matrix.runner }}";
const buildJobs = '      CARGO_BUILD_JOBS: "24"\n';
const after = `    runs-on: ${selector}\n`;
const before = "    runs-on: ${{ matrix.runner }}\n";
const featureHeader = "  rust-feature-tests:\n";
const digest = (source: Buffer) => createHash("sha256").update(generatedBody(source)).digest("hex");

type FeatureJob = {
  "runs-on": string;
  "timeout-minutes": number;
  strategy: { "fail-fast": boolean; matrix: string };
  env: Record<string, string>;
};

/** Locate the real job header, never an identically named workflow output. */
function featureStart(source: string): number {
  const headers = [...source.matchAll(/^  rust-feature-tests:\n/gm)];
  assert.equal(headers.length, 1, "one feature job");
  return headers[0]!.index;
}

/** Invert reviewed result wiring, evidence transport and exact resource selectors only. */
function requireFeaturePoolSuccessor(source: string): FeatureJob {
  const rawStart = featureStart(source);
  assert.equal(
    source.slice(rawStart).split(after).length,
    2,
    "one exact source-only execution mapping",
  );
  requireResultOutputs(parse(source), "rust-products");
  assert.equal(/^  rust-product-report:/m.test(source), false, "report is composed in Check");
  const live = withoutReceiptRetention(
    withoutDeclarationEvidence(withoutResultOutputs(source, "rust-products")),
  );
  const start = featureStart(live);
  const job = live.slice(start);
  assert.equal(job.split(after).length, 2, "one exact source-only execution mapping");
  const priorReport = read("tests/tooling/fixtures/rust-report-vp-bootstrap.before.yml.txt");
  assert.equal(
    createHash("sha256").update(priorReport).digest("hex"),
    "a7a8b625c3b2c88a4c4fb5ccd19a83fc6f20001c5bece1795a6b68a6d99d42a8",
    "the complete original report remains frozen",
  );
  // Retiring the final report also removed its one blank-line separator.
  assert.equal(job.split(buildJobs).length, 2, "one exact build concurrency");
  const original =
    live.slice(0, start) + job.replace(after, before) + "\n" + priorReport.toString("utf8");
  assert.equal(
    digest(Buffer.from(original)),
    "00ad9881c85c59b013c2424c854ce8e72dcb521def563cf538ff031d9fd78647",
    "commands, selection, gates, profiles, environment and evidence stay unchanged",
  );
  return (parse(source) as { jobs: Record<string, FeatureJob> }).jobs["rust-feature-tests"]!;
}

const actualRunner = (
  expression: string,
  logicalRunner: unknown,
  rows: unknown = "other",
): unknown =>
  runInNewContext(
    expression.slice(3, -2),
    { matrix: { runner: logicalRunner, rows } },
    { timeout: 100 },
  );

void test("source feature rows use exact reviewed hosts and build concurrency with original job bytes preserved", () => {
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
    assert.equal(
      actualRunner(job["runs-on"], runner, rows),
      platforms[0] ? windows : linuxActual,
      rows,
    );
  }
  assert.deepEqual(matrix, original, "execution mapping does not mutate planner rows or order");
  assert.equal(rustFeatureLaneInputs.includes(owner), true);
  assert.deepEqual(selectRustFeatureRows([owner], []), original, "this CI edit selects every row");
});

void test("only the exact logical Linux32 label moves", () => {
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

const fullFeatureCurrent = read(".github/workflows/01-rust-feature-tests.yml").toString("utf8");
const fullFeatureHistoricalDigest =
  "ffee982e91d45f8d070cdad5d90bed419cb46639dc0dec0ccbb9e5bf72057ecd";

void test("scheduled and manual full feature qualification retain their complete original workflow bytes", () => {
  assert.equal(digest(Buffer.from(fullFeatureCurrent)), fullFeatureHistoricalDigest);
});

void test("the FULL producer runs every row, Windows included, on its planned host", () => {
  const job = (parse(fullFeatureCurrent) as { jobs: Record<string, FeatureJob> }).jobs[
    "rust-feature-tests"
  ]!;
  assert.equal(job.env.CARGO_BUILD_JOBS, "24");
  for (const rows of [windowsRow, "other", "", null])
    for (const runner of [windows, linuxLogical, linuxActual, "unknown", null])
      assert.equal(actualRunner(job["runs-on"], runner, rows), runner);
});

void test("FULL producer custody rejects incomplete selectors and every unrelated execution mutation", () => {
  const mutations: Array<[string, string]> = [
    [featureHeader, "  missing-feature-job:\n"],
    [before, ""],
    [before, before + before],
    [before, "    runs-on: windows-2025\n"],
    [buildJobs, ""],
    [buildJobs, buildJobs + buildJobs],
    [buildJobs, buildJobs.replace("24", "4")],
    ["timeout-minutes: 45", "timeout-minutes: 90"],
    ["fail-fast: false", "fail-fast: true"],
    ["fromJSON(needs.rust-feature-plan.outputs.matrix)", "fromJSON(needs.other.outputs.matrix)"],
    ["ROWS: ${{ matrix.rows }}", "ROWS: other"],
    ["--frozen-lockfile --prefer-offline", "--prefer-offline"],
    ['run "$ROWS"', 'run "scss-products"'],
    ["toolchain: 1.100.0", "toolchain: stable"],
    ["key: rust-feature-tests", "key: other-role"],
    ["contents: read", "contents: write"],
    ['CARGO_INCREMENTAL: "0"', 'CARGO_INCREMENTAL: "1"'],
  ];
  for (const [from, to] of mutations) {
    const changed = fullFeatureCurrent.replace(from, to);
    assert.notEqual(changed, fullFeatureCurrent, from);
    assert.throws(
      () => assert.equal(digest(Buffer.from(changed)), fullFeatureHistoricalDigest),
      assert.AssertionError,
      from,
    );
  }
  for (const changed of [
    fullFeatureCurrent + "# unrelated\n",
    fullFeatureCurrent + fullFeatureCurrent,
  ])
    assert.throws(
      () => assert.equal(digest(Buffer.from(changed)), fullFeatureHistoricalDigest),
      assert.AssertionError,
    );
});

const replacements: Array<[string, string, string, boolean?]> = [
  ["missing feature job", featureHeader, "  missing-feature-job:\n"],
  [
    "missing aggregate result",
    "      rust-feature-tests:\n",
    "      missing-feature-result:\n",
    true,
  ],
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
  ["changed build jobs", buildJobs, '      CARGO_BUILD_JOBS: "12"\n'],
  [
    "hosted Windows row",
    selector,
    selector.replace("${{ ", `\${{ matrix.rows == '${windowsRow}' && 'windows-2025' || `),
  ],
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
    "forged cohort result",
    "value: ${{ jobs.pr-rust-shard.result }}",
    "value: ${{ jobs.pr-rust-shard.outputs.outcome }}",
    true,
  ],
  ["weakened full profile", "'full' || 'pr'", "'pr' || 'pr'", true],
  ["changed artifact retention", "retention-days: 7", "retention-days: 1", true],
  ["unrelated permission", "contents: read", "contents: write", true],
];

for (const [name, from, to, wholeWorkflow = false] of replacements)
  void test("feature pool custody refuses " + name, () => {
    const start = featureStart(current);
    const end = current.length;
    const original = wholeWorkflow ? current : current.slice(start, end);
    const altered = original.replace(from, to);
    assert.notEqual(altered, original, "negative control names actual source bytes");
    const changed = wholeWorkflow
      ? altered
      : current.slice(0, start) + altered + current.slice(end);
    assert.throws(() => requireFeaturePoolSuccessor(changed), { code: "ERR_ASSERTION" });
  });

void test("feature pool custody refuses job duplication, relocation and unrelated extra fields", () => {
  const start = featureStart(current);
  const end = current.length;
  const job = current.slice(start, end);
  for (const changed of [
    current + "\n" + job,
    current.slice(0, current.indexOf("jobs:\n") + 6) +
      job +
      current.slice(current.indexOf("jobs:\n") + 6, start),
    current + "\n# unreviewed workflow revision\n",
  ])
    assert.throws(() => requireFeaturePoolSuccessor(changed), { code: "ERR_ASSERTION" });
});

void test("the retained composed report rejects runtime and package-cache mutation", () => {
  const report = parse(read(".github/workflows/check.yml").toString("utf8"));
  requireComposedGate(report);
  const runtime = report.jobs["test-report"].steps.find((step: { uses?: string }) =>
    step.uses?.startsWith("actions/setup-node@"),
  );
  for (const key of ["pin", "cache"] as const) {
    const changed = structuredClone(report);
    const step =
      changed.jobs["test-report"].steps[report.jobs["test-report"].steps.indexOf(runtime)];
    if (key === "pin") step.uses = "actions/setup-node@0000000000000000000000000000000000000000";
    else step.with["package-manager-cache"] = true;
    assert.throws(() => requireComposedGate(changed), assert.AssertionError);
  }
});
