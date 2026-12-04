/** Frozen latency investigation; never changes the ordinary PR collector or budgets. */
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

export const latencyOrders = [
  ["controlA", "base", "head", "controlB"],
  ["head", "controlB", "controlA", "base"],
  ["controlB", "head", "base", "controlA"],
  ["base", "controlA", "controlB", "head"],
] as const;

type Arm = (typeof latencyOrders)[number][number];

function median(values: number[]) {
  assert.ok(values.length && values.every((n) => Number.isFinite(n) && n > 0));
  const ordered = [...values].sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2;
}

export function latencySummary(samples: Record<Arm, number[]>) {
  for (const values of Object.values(samples)) {
    assert.equal(values.length, 12);
    assert.ok(values.every((n) => Number.isFinite(n) && n > 0));
  }
  const pairedRatios = samples.base.map((n, i) => samples.head[i] / n);
  const controlPairedRatios = samples.controlA.map((n, i) => samples.controlB[i] / n);
  return {
    pairedRatios,
    controlPairedRatios,
    medianPairedRatio: median(pairedRatios),
    medianControlPairedRatio: median(controlPairedRatios),
    baseMedianMs: median(samples.base),
    headMedianMs: median(samples.head),
  };
}

export function collectLatencyStudy(options: {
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
  assert.ok(options.backend && options.vueDir && options.buildReceipts);
  assert.equal(options.pairs, 12);
  const source = { base: options.baseSource, head: options.headSource };
  assert.deepEqual(source, {
    base: "ea036b317a5cc82caec22bfc930e3ededd15fd8a",
    head: "917c650cb2830d7acc9e54af5667931949091d34",
  });
  const input = resolve(options.inputDir),
    out = resolve(options.out);
  assert.ok(!existsSync(out), "never overwrite any observation");
  assert.ok(relative(input, out).startsWith(".."));
  mkdirSync(out, { recursive: true });
  const corpus = corpusInventory(input);
  assert.equal(corpus.sfcFiles.length, 1000);
  const binaries = {
    base: binaryEvidence(resolve(options.baseBin), join(out, "versions/base"), 120000),
    head: binaryEvidence(resolve(options.headBin), join(out, "versions/head"), 120000),
  };
  for (const binary of Object.values(binaries)) assert.equal(binary.versionStatus, 0);
  const binding = verifyObservationBindings(resolve(options.buildReceipts), source, binaries);
  assert.ok(binding.qualified, "fresh ordinary builds must qualify");
  const backendPath = resolve(options.backend),
    vue = resolve(options.vueDir);
  const backend = binaryEvidence(backendPath, join(out, "versions/backend"), 120000);
  assert.equal(backend.versionStatus, 0);
  writeJson(join(out, "binding.json"), binding);
  writeJson(join(out, "corpus.json"), corpus);
  const results = [];
  for (const task of makeTasks(input, "")) {
    const isCheck = task.id.startsWith("check"),
      threads = task.threads ?? 1;
    const env = observationEnvironment(threads);
    const args = [...task.args, ...(isCheck ? ["--no-config", "--corsa-path", backendPath] : [])];
    const controls = isCheck
      ? Object.fromEntries(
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
        )
      : null;
    writeJson(join(out, `${task.id}-correctness.json`), controls);
    if (controls) {
      assert.ok(controls.base.qualified && controls.head.qualified);
      assert.deepEqual(controls.base.baseline, controls.head.baseline);
    }
    const raw = [];
    const samples: Record<Arm, number[]> = { base: [], head: [], controlA: [], controlB: [] };
    const statuses: Record<Arm, number[]> = { base: [], head: [], controlA: [], controlB: [] };
    // Warm each arm equally; supported cache roots are still independently empty.
    for (let block = -1; block < options.pairs; block++) {
      const order = latencyOrders[block < 0 ? 0 : block % latencyOrders.length];
      for (const arm of order) {
        const side = arm === "head" ? "head" : "base";
        const invocation = runObservation({
          executable: binaries[side].path,
          args,
          cwd: input,
          env,
          rawDir: join(out, "raw", task.id, `${block}-${arm}`),
          timeoutMs: 120000,
        });
        raw.push({ block, arm, side, ...invocation.receipt });
        writeJson(join(out, `${task.id}-raw.json`), raw);
        assert.ok(
          invocationSucceeded(invocation, task.allowNonZeroExit),
          `${task.id}/${block}/${arm} failed`,
        );
        const ms = invocation.receipt.wallMs;
        assert.ok(typeof ms === "number" && Number.isFinite(ms) && ms > 0);
        if (controls)
          assert.equal(invocation.receipt.status, controls[side].baseline!.errorCount > 0 ? 1 : 0);
        if (block >= 0) {
          samples[arm].push(ms);
          statuses[arm].push(invocation.receipt.status!);
        }
      }
    }
    for (const arm of ["head", "controlA", "controlB"] as const)
      assert.deepEqual(statuses[arm], statuses.base);
    if (controls)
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
        assert.deepEqual(packet, controls[side].baseline);
        writeJson(join(out, `${task.id}-${side}-post-packet.json`), packet);
      }
    results.push({
      id: task.id,
      args,
      threads,
      raw,
      samples,
      statuses,
      ...latencySummary(samples),
      controlBinarySha256: binaries.base.sha256,
    });
  }
  assert.equal(results.length, 7);
  assert.equal(corpusInventory(input).sha256, corpus.sha256);
  assert.equal(sha256(binaries.base.path), binaries.base.sha256);
  assert.equal(sha256(binaries.head.path), binaries.head.sha256);
  assert.equal(sha256(backendPath), backend.sha256);
  const report = {
    schema: "vize.script-binding-latency-study",
    version: 1,
    source,
    driver: process.env.DRIVER_SHA,
    pairs: options.pairs,
    orders: latencyOrders,
    binaries,
    backend,
    corpusSha256: corpus.sha256,
    identitiesUnchanged: true,
    results,
    limitations: [
      "All twelve balanced four-arm blocks remain; no outlier filtering, adaptive stopping or new threshold.",
      "ControlA and controlB run the identical baseline executable; source builds remain independent.",
      "Every invocation starts with empty supported caches; HOME and unlisted caches are preserved.",
      "Full normalized check packets and invalid/repair witnesses qualify outside quiet timings.",
      "Compile/lint/format retain exit and input controls, not a complete semantic packet oracle.",
      "Wall times include process startup. No RSS, PSS, allocation or shipping-profile conclusion.",
    ],
  };
  writeJson(join(out, "report.json"), report);
  const summary = [
    "# Frozen script-binding latency investigation",
    "",
    `Base ${source.base}; candidate ${source.head}. Twelve balanced four-arm blocks per lane.`,
    "",
    "| Lane | Median paired latency change | Same-binary control change |",
    "| --- | ---: | ---: |",
    ...results.map(
      (row) =>
        `| ${row.id} | ${((row.medianPairedRatio - 1) * 100).toFixed(3)}% | ${((row.medianControlPairedRatio - 1) * 100).toFixed(3)}% |`,
    ),
    "",
    ...report.limitations.map((line) => `- ${line}`),
    "",
  ].join("\n");
  writeFileSync(join(out, "summary.md"), summary);
  console.log(summary);
}
