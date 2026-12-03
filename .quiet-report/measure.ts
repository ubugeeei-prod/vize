/** Fixed affected-path/clean-control supplement using the existing observer unchanged. */
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { generateCorpus, SFC_TEMPLATES } from "../tools/benchmarks/scripts/generate.mjs";
import { collectObservation } from "../tools/benchmarks/scripts/pr-performance-observation.ts";
import {
  corpusInventory,
  observationEnvironment,
  runObservation,
  sha256,
  writeJson,
} from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import {
  assertFileCoverage,
  checkPacket,
} from "../tools/benchmarks/scripts/pr-performance-observation-check.ts";

const required = (name: string): string => {
  const value = process.env[name];
  assert(value, name);
  return value;
};
const plan = JSON.parse(readFileSync(".quiet-report/plan.json", "utf8"));
assert.equal(required("BASE_SHA"), plan.base);
assert.equal(required("HEAD_SHA"), plan.head);
assert(
  process.argv.length === 2 || (process.argv.length === 3 && process.argv[2] === "--verify-only"),
);
if (process.argv[2] === "--verify-only") {
  console.log(
    JSON.stringify({ base: plan.base, head: plan.head, primaryCalls: plan.primaryCalls }),
  );
  process.exit(0);
}
const workspace = required("GITHUB_WORKSPACE"),
  temporary = required("RUNNER_TEMP");
const output = join(workspace, "performance-observation", "quiet-report");
assert(!existsSync(output));
mkdirSync(output);
copyFileSync(".quiet-report/plan.json", join(output, "plan.json"));
copyFileSync(".quiet-report/measure.ts", join(output, "measure.ts"));
const clean = join(temporary, "quiet-report-clean-inputs");
assert(!existsSync(clean));
generateCorpus({ fileCount: 1000, benchDir: clean });
assert(SFC_TEMPLATES[0]?.includes("Hello World"));
assert(SFC_TEMPLATES[0].includes("<script setup>"));
const cleanTemplate = SFC_TEMPLATES[0].replace("<script setup>", '<script setup lang="ts">');
for (let index = 0; index < 1000; index++) {
  const name = `Component${String(index).padStart(4, "0")}.vue`;
  writeFileSync(join(clean, name), cleanTemplate.replace("Hello World", `Hello World ${index}`));
}
const configPath = join(clean, "tsconfig.json"),
  config = JSON.parse(readFileSync(configPath, "utf8"));
config.compilerOptions.paths.vue = [required("OBSERVATION_VUE")];
writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n");
const normal = (side: "base" | "head") =>
  join(
    temporary,
    `pr-performance-${side}-${required("GITHUB_RUN_ID")}-${required("GITHUB_RUN_ATTEMPT")}`,
    "ci-opt",
    "vize",
  );
// These two correctness controls finish before any supplementary timing.
// Preserve every byte/status using the same unchanged fresh-cache observer.
const cleanPackets: unknown[] = [];
for (const side of ["base", "head"] as const) {
  const invocation = runObservation({
    executable: normal(side),
    args: [
      "check",
      ".",
      "--quiet",
      "--servers",
      "1",
      "--tsconfig",
      configPath,
      "--no-config",
      "--corsa-path",
      required("OBSERVATION_CORSA"),
      "--format",
      "json",
    ],
    cwd: clean,
    env: observationEnvironment(1),
    rawDir: join(output, "clean-preflight", side),
    timeoutMs: 120_000,
  });
  assert.equal(invocation.receipt.status, 0);
  assert.equal(invocation.receipt.signal, null);
  assert.equal(invocation.receipt.error, null);
  assert.equal(invocation.stderr, "");
  const packet = checkPacket(invocation.stdout);
  assert.equal(packet.fileCount, 1001);
  assert.equal(packet.errorCount, 0);
  assert.equal(packet.warningCount, 0);
  assertFileCoverage(
    packet,
    Array.from({ length: 1000 }, (_, index) => `Component${String(index).padStart(4, "0")}.vue`),
  );
  const complete = JSON.parse(invocation.stdout);
  assert.equal(complete.programs.length, 1);
  assert.equal(complete.programs[0].files.length, 1001);
  cleanPackets.push(complete);
}
assert.deepEqual(cleanPackets[0], cleanPackets[1]);
const duration = "[0-9]+(?:\\.[0-9]+)?(?:ns|µs|ms|s)";
const summary = new RegExp(
  `^\\n([✗✓]) Type checked 1001 files in ${duration} \\(collect: ${duration}, imports: ${duration}, gen: ${duration}, corsa: ${duration}\\)\\n((?:  [^\\n]+\\n)+)$`,
  "u",
);
const results: unknown[] = [];
for (const [name, input] of [
  ["diagnostics", required("OBSERVATION_INPUT")],
  ["clean", clean],
] as const) {
  const out = join(output, name);
  const report = collectObservation({
    baseBin: normal("base"),
    headBin: normal("head"),
    baseSource: plan.base,
    headSource: plan.head,
    inputDir: input,
    out,
    runs: 12,
    warmups: 1,
    thresholdPercent: 5,
    timeoutMs: 120_000,
    tasks: "check,check-max",
    backend: required("OBSERVATION_CORSA"),
    vueDir: required("OBSERVATION_VUE"),
    buildReceipts: join(workspace, "performance-observation", "build"),
  });
  assert.equal(report.identitiesUnchanged, true);
  assert.equal(report.results.length, 2);
  for (const row of report.results) {
    assert.equal(row.reason, null, JSON.stringify(row));
    assert.equal(row.comparison.availability, "observed");
    assert.equal(row.baseRuns.length, 12);
    assert.equal(row.headRuns.length, 12);
    assert(typeof row.rss.base === "number" && Number.isFinite(row.rss.base) && row.rss.base > 0);
    assert(typeof row.rss.head === "number" && Number.isFinite(row.rss.head) && row.rss.head > 0);
    const baseline = (side: "base" | "head") =>
      JSON.parse(
        readFileSync(
          join(out, "controls", row.id, side, "raw", "baseline-full", "stdout.txt"),
          "utf8",
        ),
      );
    const packet = baseline("base");
    assert.deepEqual(
      baseline("head"),
      packet,
      "entire public packet including programs/options differs",
    );
    assert.deepEqual(Object.keys(packet).sort(), [
      "errorCount",
      "fileCount",
      "files",
      "programs",
      "warningCount",
    ]);
    assert.equal(packet.fileCount, 1001);
    assert.equal(packet.files.length, 1001);
    assert.equal(packet.programs.length, 1);
    assert.equal(packet.warningCount, 0);
    if (name === "clean") assert.equal(packet.errorCount, 0);
    else assert(packet.errorCount >= 100, "affected corpus must contain many actual diagnostics");
    assert.equal(row.raw.length, 28);
    for (const value of row.raw) {
      assert(value !== null && typeof value === "object" && !Array.isArray(value));
      const raw = value as Record<string, unknown>;
      assert.equal(raw.status, packet.errorCount ? 1 : 0);
      assert.equal(raw.signal, null);
      assert.equal(raw.error, null);
      assert(typeof raw.rawDir === "string");
      assert.equal(readFileSync(join(raw.rawDir, "stderr.txt"), "utf8"), "");
      const stdout = readFileSync(join(raw.rawDir, "stdout.txt"), "utf8"),
        match = summary.exec(stdout);
      assert(match, `unexpected complete quiet summary ${JSON.stringify(stdout)}`);
      assert.equal(match[1], packet.errorCount ? "✗" : "✓");
      assert.equal(
        match[2],
        packet.errorCount ? `  ${packet.errorCount} error(s)\n` : "  No type errors found!\n",
      );
    }
    results.push({
      corpus: name,
      lane: row.id,
      errorCount: packet.errorCount,
      fileCount: packet.fileCount,
      comparison: row.comparison,
      rss: row.rss,
      baseRuns: row.baseRuns,
      headRuns: row.headRuns,
    });
  }
  assert.equal(corpusInventory(input).sha256, report.corpus.sha256);
}
writeJson(join(output, "complete.json"), {
  planSha256: sha256(".quiet-report/plan.json"),
  driverSha256: sha256(".quiet-report/measure.ts"),
  primaryCalls: 112,
  results,
  interpretation:
    "All vectors retained; affected quiet nonJSON versus a clean control; advisory inference and one-sample RSS only, no historical pooled data or confirmation rerun.",
});
console.log(JSON.stringify({ complete: true, primaryCalls: 112, cells: results.length }));
