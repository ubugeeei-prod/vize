#!/usr/bin/env node
/** Frozen RSS investigation only; this driver branch must not replace the PR collector. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { makeTasks } from "./compare-pr-lanes.ts";
import { verifyObservationBindings } from "./pr-performance-observation-binding.ts";
import {
  qualifyCheck,
  checkPacket,
  assertFileCoverage,
} from "./pr-performance-observation-check.ts";
import {
  binaryEvidence,
  corpusInventory,
  invocationSucceeded,
  observationEnvironment,
  runObservation,
  sha256,
  writeJson,
} from "./pr-performance-observation-evidence.ts";

const orders = [
  ["controlA", "base", "head", "controlB"],
  ["head", "controlB", "controlA", "base"],
  ["controlB", "head", "base", "controlA"],
  ["base", "controlA", "controlB", "head"],
] as const;

function median(values: number[]) {
  assert.ok(values.length && values.every((value) => Number.isFinite(value) && value > 0));
  const sorted = [...values].sort((a, b) => a - b),
    middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function collectRssStudy(options: {
  baseBin: string;
  headBin: string;
  baseSource: string;
  headSource: string;
  inputDir: string;
  out: string;
  backend: string | null;
  vueDir: string | null;
  buildReceipts: string | null;
  pairs: number;
}) {
  const input = resolve(options.inputDir),
    out = resolve(options.out),
    pairs = options.pairs;
  assert.ok(options.backend && options.vueDir && options.buildReceipts);
  assert.equal(pairs, 12, "this predeclared study has exactly twelve balanced pairs");
  assert.ok(!existsSync(out), "never overwrite an observation");
  assert.ok(relative(input, out).startsWith(".."));
  const source = { base: options.baseSource, head: options.headSource };
  assert.equal(source.base, "9c51bffef517f75d4cc92010781a633377960fc6");
  assert.equal(source.head, "36568c2c0926c42d5979333040f50b6b561d6387");
  mkdirSync(out, { recursive: true });
  const corpus = corpusInventory(input);
  assert.equal(corpus.sfcFiles.length, 1000);
  const binaries = {
    base: binaryEvidence(resolve(options.baseBin), join(out, "versions/base"), 120000),
    head: binaryEvidence(resolve(options.headBin), join(out, "versions/head"), 120000),
  };
  assert.equal(binaries.base.versionStatus, 0);
  assert.equal(binaries.head.versionStatus, 0);
  const binding = verifyObservationBindings(resolve(options.buildReceipts), source, binaries);
  assert.ok(binding.qualified, "both fresh normal source-build receipts must qualify");
  const backendPath = resolve(options.backend),
    vue = resolve(options.vueDir);
  const backend = binaryEvidence(backendPath, join(out, "versions/backend"), 120000);
  assert.equal(backend.versionStatus, 0);
  writeJson(join(out, "binding.json"), binding);
  writeJson(join(out, "corpus.json"), corpus);
  const results = [];
  for (const task of makeTasks(input, "check,check-max")) {
    const threads = task.threads ?? 1,
      env = observationEnvironment(threads);
    const args = [...task.args, "--no-config", "--corsa-path", backendPath];
    const controls = Object.fromEntries(
      (["base", "head"] as const).map((side) => [
        side,
        qualifyCheck({
          binary: binaries[side].path,
          backend: backendPath,
          vueDir: vue,
          inputDir: input,
          out: join(out, "controls", task.id, side),
          expectedFiles: corpus.sfcFiles,
          threads,
          args,
          env,
          timeoutMs: 120000,
        }),
      ]),
    );
    writeJson(join(out, task.id + "-correctness.json"), controls);
    assert.ok(
      controls.base.qualified && controls.head.qualified,
      "invalid/repair/full-count witnesses must qualify",
    );
    assert.deepEqual(
      controls.base.baseline,
      controls.head.baseline,
      "complete diagnostic packets must agree",
    );
    const raw = [];
    const samples: Record<string, number[]> = { base: [], head: [], controlA: [], controlB: [] };
    for (let pair = 0; pair < pairs; pair++) {
      for (const arm of orders[pair % orders.length]) {
        // The two control arms use the exact same baseline executable, not two builds.
        const side = arm === "head" ? "head" : "base";
        const invocation = runObservation({
          executable: binaries[side].path,
          args,
          cwd: input,
          env,
          rawDir: join(out, "raw", task.id, `${pair}-${arm}`),
          timeoutMs: 120000,
          memory: true,
        });
        raw.push({ pair, arm, side, ...invocation.receipt });
        writeJson(join(out, task.id + "-raw.json"), raw);
        assert.ok(
          invocationSucceeded(invocation, task.allowNonZeroExit),
          `${task.id}/${pair}/${arm} failed`,
        );
        const packet = controls[side].baseline;
        assert.ok(packet);
        assert.equal(
          invocation.receipt.status,
          packet.errorCount > 0 ? 1 : 0,
          "quiet exit must match qualified full packet",
        );
        const rss = invocation.receipt.maxRssBytes;
        assert.ok(typeof rss === "number" && rss > 0, "GNU time must report positive RSS");
        samples[arm].push(rss);
      }
    }
    for (const side of ["base", "head"] as const) {
      const after = runObservation({
        executable: binaries[side].path,
        args: [...args, "--format", "json"],
        cwd: input,
        env,
        rawDir: join(out, "post", task.id, side),
        timeoutMs: 120000,
      });
      assert.ok(invocationSucceeded(after, true));
      const packet = checkPacket(after.stdout);
      assertFileCoverage(packet, corpus.sfcFiles);
      assert.equal(after.receipt.status, packet.errorCount > 0 ? 1 : 0);
      assert.deepEqual(packet, controls[side].baseline, "complete packet changed after RSS cohort");
      writeJson(join(out, `${task.id}-${side}-post-packet.json`), packet);
    }
    const ratios = samples.base.map((rss, index) => samples.head[index] / rss);
    const controlRatios = samples.controlA.map((rss, index) => samples.controlB[index] / rss);
    results.push({
      id: task.id,
      args,
      threads,
      raw,
      samples,
      pairedRatios: ratios,
      medianPairedRatio: median(ratios),
      controlPairedRatios: controlRatios,
      medianControlPairedRatio: median(controlRatios),
      controlBinarySha256: binaries.base.sha256,
      baseMedianBytes: median(samples.base),
      headMedianBytes: median(samples.head),
    });
  }
  assert.equal(results.length, 2);
  assert.equal(corpusInventory(input).sha256, corpus.sha256, "inputs changed");
  assert.equal(sha256(binaries.base.path), binaries.base.sha256);
  assert.equal(sha256(binaries.head.path), binaries.head.sha256);
  assert.equal(sha256(backendPath), backend.sha256);
  const report = {
    schema: "vize.script-binding-rss-study",
    version: 1,
    source,
    driver: process.env.DRIVER_SHA,
    pairs,
    orders,
    binaries,
    backend,
    corpusSha256: corpus.sha256,
    identitiesUnchanged: true,
    results,
    limitations: [
      "GNU time reports one process or waited-child maximum, not combined process-tree RSS or PSS.",
      "Each RSS invocation starts with its own empty supported cache roots; HOME and other caches are preserved.",
      "No latency ranking, allocation instrumentation or budget changes. All twelve pairs and same-binary controls are retained.",
      "Full normalized check packets and invalid/repair witnesses qualify outside the measured quiet invocations.",
    ],
  };
  writeJson(join(out, "report.json"), report);
  const summary = [
    "# Frozen script-binding RSS investigation",
    "",
    `Base ${source.base}; candidate ${source.head}. Twelve balanced pairs per lane.`,
    "",
    "| Lane | Median paired RSS change | Same-binary control change |",
    "| --- | ---: | ---: |",
    ...results.map(
      (row) =>
        `| ${row.id} | ${((row.medianPairedRatio - 1) * 100).toFixed(3)}% | ${((row.medianControlPairedRatio - 1) * 100).toFixed(3)}% |`,
    ),
    "",
    ...report.limitations.map((text) => `- ${text}`),
    "",
  ].join("\n");
  writeFileSync(join(out, "summary.md"), summary);
  console.log(summary);
}
