import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";

import { parseGnuTime, runOrder } from "../../tools/benchmarks/scripts/typecheck-scaling.ts";
import {
  assertPairedDigests,
  packetDigest,
  pairedOrder,
} from "../../tools/benchmarks/scripts/typecheck-scaling-paired.ts";
import type { Plant } from "../../tools/benchmarks/scripts/scale-project-generator.ts";
import {
  type Diagnostic,
  gate,
  parseRun,
  splitStats,
  statNumber,
} from "../../tools/benchmarks/scripts/typecheck-scaling-gate.ts";
import {
  type Cell,
  type Sample,
  type ScalingResults,
  growthOf,
  performanceTargets,
  renderSummary,
  rowOf,
  sampleDeviation,
} from "../../tools/benchmarks/scripts/typecheck-scaling-report.ts";
import { growthBudget } from "../../tools/benchmarks/scripts/typecheck-scaling-budget.ts";
import {
  niceCeiling,
  renderScalingSvg,
} from "../../tools/benchmarks/scripts/typecheck-scaling-svg.ts";
import {
  CORSA_TOPOLOGY_TOOLS,
  invocation,
  topologyDiagnosticRefusal,
} from "../../tools/benchmarks/scripts/typecheck-scaling-tools.ts";
import { writeRunReceipt } from "../../tools/benchmarks/scripts/typecheck-scaling-receipt.ts";

void test("focused Corsa topology lanes pin one checker and the selected server count", () => {
  assert.deepEqual(
    CORSA_TOPOLOGY_TOOLS.map((tool) => tool.id),
    [
      "vize-check-servers-1",
      "vize-check-servers-2",
      "vize-check-servers-4",
      "vize-check-servers-8",
    ],
  );
  for (const tool of CORSA_TOPOLOGY_TOOLS) {
    const selected = invocation(
      tool,
      {
        target: "/target",
        node: "/node",
        vizeCli: "/vize",
        corsa: "/corsa",
        vueTsc: "/vue-tsc",
        vueDir: "/vue",
        hosts: {} as never,
        nuxtModules: null,
        vizeNuxtDir: null,
      },
      "/project",
      "vue",
    );
    assert.deepEqual(selected.args.slice(-4), [
      "--servers",
      tool.id.slice("vize-check-servers-".length),
      "--checkers",
      "1",
    ]);
  }
});

void test("paired scaling alternates roles and refuses any complete packet mismatch", () => {
  assert.deepEqual(
    Array.from({ length: 5 }, (_, cycle) => pairedOrder(cycle)),
    [
      ["base", "head"],
      ["head", "base"],
      ["base", "head"],
      ["head", "base"],
      ["base", "head"],
    ],
  );
  const packet = {
    files: [{ file: "src/App.vue", diagnostics: ["error:1:1 [TS2322] mismatch"] }],
    errorCount: 1,
    warningCount: 0,
    fileCount: 1,
  };
  const exact = packetDigest(packet);
  assert.equal(assertPairedDigests([{ packetDigest: exact }, { packetDigest: exact }]), exact);
  assert.throws(
    () =>
      assertPairedDigests([
        { packetDigest: exact },
        { packetDigest: packetDigest({ ...packet, errorCount: 2 }) },
      ]),
    /complete diagnostic packets differ/u,
  );
});

void test("focused Corsa topology comparisons require every exact diagnostic fingerprint", () => {
  const exact = CORSA_TOPOLOGY_TOOLS.map((tool) => ({
    tool: tool.id,
    fingerprint: "same",
    refused: null,
  }));
  assert.equal(topologyDiagnosticRefusal(exact), null);
  assert.match(
    topologyDiagnosticRefusal(
      exact.map((entry, index) => (index === 2 ? { ...entry, fingerprint: "different" } : entry)),
    ) ?? "",
    /fingerprints differ/u,
  );
  assert.match(
    topologyDiagnosticRefusal(
      exact.map((entry, index) => (index === 1 ? { ...entry, refused: "failed" } : entry)),
    ) ?? "",
    /incomplete lanes \(vize-check-servers-2\)/u,
  );
});

void test("scaling evidence preserves complete output and a compact receipt", () => {
  const out = mkdtempSync(join(tmpdir(), "vize-scaling-evidence-"));
  try {
    writeRunReceipt({
      out,
      tool: "vize-check-servers-1",
      tag: "topology",
      phase: "sample 1",
      bin: "/vize",
      args: ["check"],
      cwd: "/project",
      cacheDir: "/cache",
      timed: true,
      nodeOptions: "--max-old-space-size=98304",
      run: {
        output: { status: 0, stdout: "diagnostics\n", stderr: "timing\n" },
        wallMs: 12,
        cpuMs: 30,
        maxRssKb: 4096,
      },
    });
    const raw = join(out, "raw", "topology");
    assert.equal(readFileSync(join(raw, "sample-1.stdout"), "utf8"), "diagnostics\n");
    assert.equal(readFileSync(join(raw, "sample-1.stderr"), "utf8"), "timing\n");
    const receipt = JSON.parse(readFileSync(join(raw, "sample-1.json"), "utf8"));
    assert.equal(receipt.tool, "vize-check-servers-1");
    assert.deepEqual(receipt.env, {
      FORCE_COLOR: "0",
      NO_COLOR: "1",
      NODE_OPTIONS: "--max-old-space-size=98304",
      XDG_CACHE_HOME: "/cache",
      TMPDIR: "/cache",
      NODE_DISABLE_COMPILE_CACHE: "1",
      VIZE_CONFIG_CACHE: "0",
    });
    assert.equal("stdout" in receipt, false);
    assert.equal("stderr" in receipt, false);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

const diagnostic = (file: string, line: number, code: string, kind = "error"): Diagnostic => [
  file,
  kind,
  String(line),
  "3",
  code,
  "message",
];
const PLANTS: Plant[] = [
  { kind: "script", file: "src/a.vue", line: 4, codes: ["TS2322"] },
  { kind: "v-model", file: "src/b.vue", line: 9, codes: ["TS2322"] },
  { kind: "emit-script", file: "src/b.vue", line: 12, codes: ["TS2345", "TS2769"] },
];

void test("the gate accepts exactly the planted errors and refuses anything else", () => {
  const exact = [
    diagnostic("src/a.vue", 4, "TS2322"),
    diagnostic("src/b.vue", 9, "TS2322"),
    diagnostic("src/b.vue", 12, "TS2769"),
  ];
  assert.equal(gate("tool", exact, PLANTS).ok, true);
  assert.equal(
    gate("tool", [...exact, diagnostic("src/c.vue", 1, "TS7006", "warning")], PLANTS).warnings,
    1,
  );
  const nothing = gate("tool", [], PLANTS);
  assert.equal(nothing.ok, false);
  assert.equal(nothing.missing.length, 3);
  const extra = gate("tool", [...exact, diagnostic("src/c.vue", 2, "TS2353")], PLANTS);
  assert.deepEqual([extra.ok, extra.unexpected.length], [false, 1]);
  const wrongCode = gate("tool", [diagnostic("src/a.vue", 4, "TS2339"), ...exact.slice(1)], PLANTS);
  assert.deepEqual(
    [wrongCode.ok, wrongCode.missing.length, wrongCode.unexpected.length],
    [false, 1, 1],
  );
  const mapperPlants: Plant[] = [PLANTS[0] as Plant, PLANTS[1] as Plant];
  // The mapper lanes report the `v-model` plant since #11643, like every tool.
  assert.equal(gate("tsc-vize-mapper", exact.slice(0, 2), mapperPlants).ok, true);
  assert.equal(gate("tsc-vize-mapper", [exact[0] as Diagnostic], mapperPlants).ok, false);
  const doubled = gate("tool", [...exact, diagnostic("src/b.vue", 9, "TS2322")], PLANTS);
  assert.deepEqual([doubled.ok, doubled.unexpected.length], [false, 1]);
});

void test("statistics split off tsc output and vize JSON parses into the same diagnostics", (t: TestContext) => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "typecheck-scaling-")));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const stdout = [
    "src/a.vue(4,7): error TS2322: Type 'string' is not assignable to type 'number'.",
    "Files:                         120",
    "Types:                      54,321",
    "Instantiations:             987654",
    "Memory used:               123456K",
    "Check time:                  1.25s",
    "",
  ].join("\n");
  const { text, stats } = splitStats(stdout);
  assert.equal(text.split("\n").length, 1);
  assert.equal(statNumber(stats, ["Types"]), 54321);
  assert.equal(statNumber(stats, ["Check time"]), 1.25);
  assert.equal(statNumber(stats, ["Missing"]), null);
  assert.throws(
    () => splitStats(`${stdout}src/b.vue(1,1): error TS1: late\n`),
    /after the statistics/u,
  );
  const text_ = parseRun({ status: 2, stdout, stderr: "" }, cwd, "text");
  assert.deepEqual(
    text_.diagnostics.map((d) => d.slice(0, 5)),
    [["src/a.vue", "error", "4", "7", "TS2322"]],
  );
  const json = JSON.stringify({
    files: [
      {
        file: "src/a.vue",
        diagnostics: ["error:4:7 [TS2322] Type 'string' is not assignable to type 'number'."],
      },
    ],
    errorCount: 1,
    warningCount: 0,
  });
  const vize = parseRun({ status: 1, stdout: json, stderr: "" }, cwd, "json");
  assert.deepEqual(vize.diagnostics, text_.diagnostics);
  assert.throws(() => parseRun({ status: 0, stdout: "", stderr: "" }, cwd, "json"));
});

const sample = (cpuMs: number, rssKb: number): Sample => ({
  wallMs: cpuMs / 4,
  cpuMs,
  maxRssKb: rssKb,
  errors: 1,
  warnings: 0,
  fingerprint: "f",
  types: 10,
  instantiations: 20,
  checkTimeS: 0.5,
});
const cell = (
  tool: Cell["tool"],
  sfcs: number,
  cpuMs: number,
  rssKb: number,
  refused: string | null = null,
): Cell => ({
  tool,
  label: tool,
  vize: tool !== "vue-tsc",
  kind: "vue",
  sfcs,
  plants: 7,
  mode: "-p",
  cold: sample(cpuMs * 1.2, rssKb),
  runs: [sample(cpuMs, rssKb), sample(cpuMs * 1.1, rssKb), sample(cpuMs * 0.9, rssKb)],
  refused,
});
const results = (cells: Cell[]): ScalingResults => ({
  schemaVersion: 1,
  sha: "0".repeat(40),
  runner: "test",
  machine: "32 vCPUs, 128 GiB",
  measured: true,
  runs: 3,
  generatedAt: "2026-11-03T00:00:00.000Z",
  runUrl: null,
  nodeOptions: "--max-old-space-size=32768",
  gnuTime: "GNU time 1.9",
  provenance: { vize: { version: "1.0.0", path: "/x", sha256: "ab" } },
  cells,
});

void test("rows report sample standard deviation beside their medians", () => {
  assert.equal(sampleDeviation([1, 2, 3]), 1);
  assert.equal(sampleDeviation([4]), 0);
  const row = rowOf(cell("vize-check", 1000, 1000, 100_000));
  assert.equal(row.cpuMs, 1000);
  assert.equal(row.cpuDeviationMs, 100);
});

void test("growth flags per-SFC growth and steps, and refused cells never contribute", () => {
  const cells = [
    cell("vue-tsc", 1000, 1000, 100_000),
    cell("vue-tsc", 5000, 5000, 500_000),
    cell("vue-tsc", 20000, 20000, 2_000_000),
    cell("vize-check", 1000, 1000, 100_000),
    cell("vize-check", 5000, 5000, 400_000),
    cell("vize-check", 20000, 60000, 1_000_000),
    cell("tsc-vue-mapper", 1000, 1000, 1, "missed plants"),
    cell("tsc-vue-mapper", 5000, 5000, 1),
  ];
  const growth = growthOf(cells.map(rowOf));
  const linear = growth.find((g) => g.tool === "vue-tsc");
  assert.equal(linear?.flags.length, 0);
  assert.equal(linear?.perSfc.cpuMs, 1);
  const bad = growth.find((g) => g.tool === "vize-check");
  assert.equal(bad?.perSfc.cpuMs, 3);
  assert.ok((bad?.step.cpuMs ?? 0) > 1.5);
  assert.equal(bad?.flags.length, 2);
  assert.equal(
    growth.some((g) => g.tool === "tsc-vue-mapper"),
    false,
  );
  const summary = renderSummary(results(cells));
  assert.match(summary, /## Refused \(1\)/u);
  assert.match(summary, /\| vize-check \| 20000 \| 15\.00 \| 1\.50 \| 60\.00 \| 6\.00 \|/u);
  assert.match(summary, /\*\*superlinear\*\*: per-SFC CPU ×3\.00 from 1000 to 20000/u);
  assert.match(summary, /## Vize growth budget/u);
  assert.match(summary, /\*\*failed\*\*/u);
});

void test("a positive marginal cost after a zero baseline fails closed", () => {
  const cells = [
    cell("vize-check", 1000, 1000, 100_000),
    cell("vize-check", 5000, 1000, 500_000),
    cell("vize-check", 20000, 30000, 2_000_000),
  ];
  const growth = growthOf(cells.map(rowOf));
  assert.equal(growth[0]?.step.cpuMs, Number.POSITIVE_INFINITY);
  const budget = growthBudget(growth);
  assert.equal(budget.status, "failed");
  assert.deepEqual(
    budget.failures.map((entry) => [entry.metric, entry.shape, entry.value]),
    [["cpuMs", "step", "infinite"]],
  );
  assert.match(renderSummary(results(cells)), /marginal step CPU \| ×∞ .* \*\*fail\*\*/u);
  assert.equal(JSON.parse(JSON.stringify(budget)).failures[0]?.value, "infinite");
});

void test("Vize growth fails closed except for the exact bounded historical declaration", () => {
  const declared = growthBudget([
    {
      tool: "vize-check",
      kind: "vue",
      label: "vize check",
      vize: true,
      sizes: [1000, 5000, 20000],
      perSfc: { wallMs: 1, cpuMs: 1.7, rssKb: 1 },
      step: { wallMs: 1, cpuMs: 1.75, rssKb: 1 },
      flags: ["known CPU curve"],
    },
  ]);
  assert.equal(declared.status, "passed");
  assert.deepEqual(
    declared.checked
      .filter((entry) => entry.declaration)
      .map((entry) => [entry.shape, entry.ceiling]),
    [
      ["perSfc", 1.8],
      ["step", 1.8],
    ],
  );

  const wrongSizes = growthBudget([
    {
      tool: "vize-check",
      kind: "vue",
      label: "vize check",
      vize: true,
      sizes: [1000, 4000, 20000],
      perSfc: { wallMs: 1, cpuMs: 1.7, rssKb: 1 },
      step: { wallMs: 1, cpuMs: 1.75, rssKb: 1 },
      flags: ["undeclared CPU curve"],
    },
  ]);
  assert.equal(wrongSizes.status, "failed");
  assert.equal(wrongSizes.failures.length, 2);
  assert.ok(wrongSizes.failures.every((entry) => entry.declaration === null));

  const exceeded = growthBudget([
    {
      tool: "vize-check",
      kind: "vue",
      label: "vize check",
      vize: true,
      sizes: [1000, 5000, 20000],
      perSfc: { wallMs: 1, cpuMs: 1.81, rssKb: 1 },
      step: { wallMs: 1, cpuMs: 1.81, rssKb: 1 },
      flags: ["bounded CPU curve regressed"],
    },
  ]);
  assert.equal(exceeded.status, "failed");
  assert.ok(exceeded.failures.every((entry) => entry.ceiling === 1.8));

  const reference = growthBudget([
    {
      tool: "vue-tsc",
      kind: "vue",
      label: "vue-tsc",
      vize: false,
      sizes: [1000, 5000, 20000],
      perSfc: { wallMs: 3, cpuMs: 3, rssKb: 3 },
      step: { wallMs: 3, cpuMs: 3, rssKb: 3 },
      flags: ["reference curve"],
    },
  ]);
  assert.deepEqual(reference, {
    status: "passed",
    defaultCeiling: 1.5,
    checked: [],
    failures: [],
  });
});

void test("performance targets require exact diagnostics and every cold and warm threshold", () => {
  const targetCell = (
    tool: Cell["tool"],
    wallMs: number,
    rssKb: number,
    fingerprint = "same",
  ): Cell => {
    const value = cell(tool, 1000, wallMs * 4, rssKb);
    value.runs = value.runs.map((entry) => ({ ...entry, wallMs, fingerprint }));
    value.cold = { ...value.cold!, wallMs, fingerprint };
    return value;
  };
  const passing = [
    targetCell("tsc-vize-mapper", 4, 1000),
    targetCell("tsc-vue-mapper", 400, 10_000),
    targetCell("tsrs-fast-parallel-vize-mapper", 499, 2000),
  ];
  const [target] = performanceTargets(passing);
  assert.equal(target?.met, true);
  assert.equal(target?.mapperWarmSpeedup, 100);
  assert.equal(target?.mapperColdMemoryReduction, 10);
  assert.equal(target?.tsrsWarmMs, 499);

  const mismatched = passing.map((entry) => ({
    ...entry,
    runs:
      entry.tool === "tsc-vue-mapper"
        ? entry.runs.map((sample) => ({ ...sample, fingerprint: "different" }))
        : entry.runs,
  }));
  const [failed] = performanceTargets(mismatched);
  assert.equal(failed?.met, false);
  assert.ok(failed?.missing.includes("diagnostic parity"));

  const mismatchedTsrs = passing.map((entry) => ({
    ...entry,
    runs:
      entry.tool === "tsrs-fast-parallel-vize-mapper"
        ? entry.runs.map((sample) => ({ ...sample, fingerprint: "different" }))
        : entry.runs,
  }));
  const [tsrsFailed] = performanceTargets(mismatchedTsrs);
  assert.equal(tsrsFailed?.met, false);
  assert.ok(tsrsFailed?.missing.includes("diagnostic parity"));

  const summary = renderSummary(results(passing));
  assert.match(summary, /## Performance targets/u);
  assert.match(summary, /\| vue 1,000 SFCs \| exact \| ×100\.00 \/ ×100\.00 \|/u);
  assert.match(summary, /\| \*\*met\*\* \|/u);
});

void test("the plot draws one line per tool in each of the six panels", () => {
  assert.equal(niceCeiling(0.7), 1);
  assert.equal(niceCeiling(37), 50);
  const svg = renderScalingSvg(
    results([
      cell("vue-tsc", 1000, 1000, 100_000),
      cell("vue-tsc", 5000, 5000, 500_000),
      cell("vize-check", 1000, 900, 90_000),
      cell("vize-check", 5000, 4000, 400_000),
    ]),
  );
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/u);
  assert.equal(svg.match(/<polyline /gu)?.length, 12);
  assert.equal(svg.match(/stroke-dasharray/gu)?.length, 7);
  assert.match(svg, /<title>vize-check, 5000 SFCs: 0\.80 ms<\/title>/u);
});

void test("GNU time records and run order", () => {
  assert.deepEqual(
    parseGnuTime("vize-time wall=1.50 user=2.00 sys=0.25 maxrss_kb=4096 status=2\n"),
    { maxRssKb: 4096, status: 2 },
  );
  assert.throws(() => parseGnuTime("Command terminated by signal 9\n"), /unexpected GNU time/u);
  assert.deepEqual(runOrder([1, 2, 3], 1), [3, 2, 1]);
});
