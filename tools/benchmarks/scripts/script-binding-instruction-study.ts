/** Frozen whole-product instruction investigation, independent of budget enforcement. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { makeTasks } from "./compare-pr-lanes.ts";
import { verifyObservationBindings } from "./pr-performance-observation-binding.ts";
import {
  binaryEvidence,
  corpusInventory,
  invocationSucceeded,
  observationEnvironment,
  runObservation,
  sha256,
  writeJson,
} from "./pr-performance-observation-evidence.ts";
import { latencyOrders } from "./script-binding-latency-study.ts";

export function callgrindInstructions(profile: string): number {
  assert.match(profile, /^events: Ir$/mu, "only guest instruction counts belong to this study");
  const summaries = [...profile.matchAll(/^summary: ([0-9]+)$/gmu)];
  assert.equal(summaries.length, 1, "one complete callgrind part is required");
  const count = Number(summaries[0][1]);
  assert.ok(Number.isSafeInteger(count) && count > 0, "missing or invalid instruction count");
  return count;
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[1] + sorted[2]) / 2;
}

export function collectInstructionStudy(options: {
  baseBin: string;
  headBin: string;
  baseSource: string;
  headSource: string;
  inputDir: string;
  out: string;
  buildReceipts: string | null;
  blocks: number;
}) {
  assert.equal(options.blocks, 4);
  const source = { base: options.baseSource, head: options.headSource };
  assert.deepEqual(source, {
    base: "ea036b317a5cc82caec22bfc930e3ededd15fd8a",
    head: "2ea06c7ac32ae89ad42ecd63307c4585b6e641a1",
  });
  const input = resolve(options.inputDir),
    out = resolve(options.out);
  assert.ok(!existsSync(out), "never overwrite evidence");
  assert.ok(relative(input, out).startsWith(".."));
  mkdirSync(out, { recursive: true });
  const corpus = corpusInventory(input);
  assert.equal(corpus.sfcFiles.length, 1000);
  const binaries = {
    base: binaryEvidence(resolve(options.baseBin), join(out, "versions/base"), 120000),
    head: binaryEvidence(resolve(options.headBin), join(out, "versions/head"), 120000),
  };
  for (const binary of Object.values(binaries)) assert.equal(binary.versionStatus, 0);
  const binding = verifyObservationBindings(options.buildReceipts, source, binaries);
  assert.ok(binding.qualified, "both independent fresh normal builds must qualify");
  const tool = binaryEvidence("/usr/bin/valgrind", join(out, "versions/valgrind"), 120000);
  assert.equal(tool.versionStatus, 0);
  const packageFiles = spawnSync("dpkg", ["-L", "valgrind"], { encoding: "utf8" });
  assert.equal(packageFiles.status, 0);
  const backends = packageFiles.stdout
    .split("\n")
    .filter((file) => file.endsWith("/callgrind-amd64-linux"));
  assert.equal(backends.length, 1);
  const backend = {
    path: backends[0],
    sha256: sha256(backends[0]),
    bytes: statSync(backends[0]).size,
  };
  writeJson(join(out, "binding.json"), binding);
  writeJson(join(out, "corpus.json"), corpus);
  const results = [];
  for (const task of makeTasks(input, "lint,fmt")) {
    assert.equal(task.threads ?? 1, 1);
    const env = observationEnvironment(1);
    const samples: Record<string, number[]> = { base: [], head: [], controlA: [], controlB: [] };
    const statuses: Record<string, number[]> = { base: [], head: [], controlA: [], controlB: [] };
    const raw = [];
    for (let block = 0; block < 4; block++) {
      for (const arm of latencyOrders[block]) {
        const side = arm === "head" ? "head" : "base";
        const rawDir = join(out, "raw", task.id, `${block}-${arm}`);
        const profile = join(rawDir, "callgrind.out");
        const args = [
          "--tool=callgrind",
          "--cache-sim=no",
          "--branch-sim=no",
          "--error-exitcode=125",
          `--callgrind-out-file=${profile}`,
          binaries[side].path,
          ...task.args,
        ];
        const invocation = runObservation({
          executable: tool.path,
          args,
          cwd: input,
          env,
          rawDir,
          timeoutMs: 300000,
        });
        raw.push({ block, arm, side, profile, ...invocation.receipt });
        writeJson(join(out, `${task.id}-raw.json`), raw);
        assert.ok(
          invocationSucceeded(invocation, task.allowNonZeroExit),
          `${task.id}/${block}/${arm} failed`,
        );
        const instructions = callgrindInstructions(readFileSync(profile, "utf8"));
        samples[arm].push(instructions);
        statuses[arm].push(invocation.receipt.status!);
      }
    }
    for (const arm of ["head", "controlA", "controlB"])
      assert.deepEqual(statuses[arm], statuses.base);
    const pairedRatios = samples.base.map((n, i) => samples.head[i] / n);
    const controlPairedRatios = samples.controlA.map((n, i) => samples.controlB[i] / n);
    results.push({
      id: task.id,
      args: task.args,
      threads: 1,
      raw,
      samples,
      statuses,
      pairedRatios,
      controlPairedRatios,
      medianPairedRatio: median(pairedRatios),
      medianControlPairedRatio: median(controlPairedRatios),
      controlBinarySha256: binaries.base.sha256,
    });
  }
  assert.equal(results.length, 2);
  assert.equal(corpusInventory(input).sha256, corpus.sha256);
  for (const binary of Object.values(binaries)) assert.equal(sha256(binary.path), binary.sha256);
  assert.equal(sha256(tool.path), tool.sha256);
  assert.equal(sha256(backend.path), backend.sha256);
  const report = {
    schema: "vize.script-binding-instruction-study",
    version: 1,
    source,
    driver: process.env.DRIVER_SHA,
    blocks: 4,
    orders: latencyOrders,
    binaries,
    tool,
    backend,
    corpusSha256: corpus.sha256,
    identitiesUnchanged: true,
    results,
    limitations: [
      "Guest instruction counts only: not uninstrumented latency, cache behavior, memory or Go backend work.",
      "Ordinary ci-opt CLI binaries remain unmodified; Callgrind observes them externally.",
      "All four balanced blocks and same-baseline-executable controls remain; no filtering or new budget.",
      "Only one-thread lint and format are covered; no maximum-thread or check performance conclusion.",
      "Inputs and exit contracts qualify, not a complete semantic packet oracle for these two products.",
      "Every invocation starts with empty supported caches; HOME and unlisted caches are preserved.",
      "Existing 104 stage and four formatter budget checks remain independent and unchanged.",
    ],
  };
  writeJson(join(out, "report.json"), report);
  const summary = [
    "# Frozen whole-product instruction investigation",
    "",
    `Base ${source.base}; candidate ${source.head}; four balanced blocks per lane.`,
    "",
    "| Lane | Median paired instruction change | Same-binary control |",
    "| --- | ---: | ---: |",
    ...results.map(
      (row) =>
        `| ${row.id} | ${((row.medianPairedRatio - 1) * 100).toFixed(5)}% | ${((row.medianControlPairedRatio - 1) * 100).toFixed(5)}% |`,
    ),
    "",
    ...report.limitations.map((line) => `- ${line}`),
    "",
  ].join("\n");
  writeFileSync(join(out, "summary.md"), summary);
  console.log(summary);
}
