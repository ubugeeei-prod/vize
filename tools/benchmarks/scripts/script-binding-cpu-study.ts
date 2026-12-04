/** Frozen CPU attribution of the two adverse lanes; no filtering or acceptance threshold. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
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

import { latencyOrders, latencySummary } from "./script-binding-latency-study.ts";

type Arm = (typeof latencyOrders)[number][number];

export function nativeCpuUsage(text: string) {
  const field = (label: string, pattern: string) => {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const matches = [...text.matchAll(new RegExp(`^\\s*${escaped}:\\s*(${pattern})\\s*$`, "gm"))];
    assert.equal(matches.length, 1, `one original GNU time ${label} field required`);
    return matches[0][1];
  };
  const userSeconds = Number(field("User time (seconds)", "[0-9]+\\.[0-9]{2}"));
  const systemSeconds = Number(field("System time (seconds)", "[0-9]+\\.[0-9]{2}"));
  const elapsed = field(
    "Elapsed (wall clock) time (h:mm:ss or m:ss)",
    "[0-9]+(?::[0-9]{2}){1,2}\\.[0-9]{2}",
  );
  const components = elapsed.split(":").map(Number);
  const elapsedMs = components.reduce((seconds, part) => seconds * 60 + part, 0) * 1000;
  const exitCode = Number(field("Exit status", "[0-9]+"));
  assert.ok(userSeconds + systemSeconds > 0 && elapsedMs > 0);
  return {
    userSeconds,
    systemSeconds,
    elapsedMs,
    exitCode,
    voluntaryContextSwitches: Number(field("Voluntary context switches", "[0-9]+")),
    involuntaryContextSwitches: Number(field("Involuntary context switches", "[0-9]+")),
    minorFaults: Number(field("Minor (reclaiming a frame) page faults", "[0-9]+")),
    majorFaults: Number(field("Major (requiring I/O) page faults", "[0-9]+")),
  };
}

export function collectCpuStudy(options: {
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
  assert.equal(process.platform, "linux", "GNU time resource accounting is Linux-only");
  assert.ok(options.backend && options.vueDir && options.buildReceipts);
  assert.equal(options.pairs, 12);
  const source = { base: options.baseSource, head: options.headSource };
  assert.deepEqual(source, {
    base: "ea036b317a5cc82caec22bfc930e3ededd15fd8a",
    head: "2ea06c7ac32ae89ad42ecd63307c4585b6e641a1",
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
  const timer = binaryEvidence("/usr/bin/time", join(out, "versions/gnu-time"), 120000);
  assert.equal(timer.versionStatus, 0);
  for (const task of makeTasks(input, "").filter(
    (task) => task.id === "lint" || task.id === "check-max",
  )) {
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
    const cpuSamples: Record<Arm, number[]> = { base: [], head: [], controlA: [], controlB: [] };
    const childWallSamples: Record<Arm, number[]> = {
      base: [],
      head: [],
      controlA: [],
      controlB: [],
    };
    const statuses: Record<Arm, number[]> = { base: [], head: [], controlA: [], controlB: [] };
    // Warm each arm equally; supported cache roots are still independently empty.
    for (let block = -1; block < options.pairs; block++) {
      const order = latencyOrders[block < 0 ? 0 : block % latencyOrders.length];
      for (const arm of order) {
        const side = arm === "head" ? "head" : "base";
        const invocation = runObservation({
          executable: binaries[side].path,
          args,
          memory: true,
          cwd: input,
          env,
          rawDir: join(out, "raw", task.id, `${block}-${arm}`),
          timeoutMs: 120000,
        });
        const resourceFile = join(invocation.receipt.rawDir!, "gnu-time.txt");
        const usage = nativeCpuUsage(readFileSync(resourceFile, "utf8"));
        assert.equal(usage.exitCode, invocation.receipt.status);
        const cpuMs = (usage.userSeconds + usage.systemSeconds) * 1000;
        const childMs = usage.elapsedMs;
        assert.ok(invocation.receipt.maxRssBytes! > 0);
        raw.push({ block, arm, side, usage, ...invocation.receipt });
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
          cpuSamples[arm].push(cpuMs);
          childWallSamples[arm].push(childMs);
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
      cpuSamples,
      childWallSamples,
      cpuSummary: latencySummary(cpuSamples),
      childWallSummary: latencySummary(childWallSamples),
      controlBinarySha256: binaries.base.sha256,
    });
  }
  assert.equal(results.length, 2);
  assert.equal(corpusInventory(input).sha256, corpus.sha256);
  assert.equal(sha256(binaries.base.path), binaries.base.sha256);
  assert.equal(sha256(binaries.head.path), binaries.head.sha256);
  assert.equal(sha256(backendPath), backend.sha256);
  const report = {
    schema: "vize.script-binding-cpu-study",
    version: 1,
    source,
    driver: process.env.DRIVER_SHA,
    pairs: options.pairs,
    orders: latencyOrders,
    binaries,
    backend,
    resourceObserver: {
      method: "existing runObservation memory=true / GNU time -v",
      executable: timer,
      userAndSystemTimeResolutionMs: 10,
      elapsedTimeResolutionMs: 10,
    },
    corpusSha256: corpus.sha256,
    identitiesUnchanged: true,
    results,
    limitations: [
      "All twelve balanced four-arm blocks remain; no outlier filtering, adaptive stopping or new threshold.",
      "ControlA and controlB run the identical baseline executable; source builds remain independent.",
      "Every invocation starts with empty supported caches; HOME and unlisted caches are preserved.",
      "Full normalized check packets and invalid/repair witnesses qualify outside quiet timings.",
      "Lint retains exit and input controls, not a complete semantic packet oracle.",
      "Outer wall times include GNU time startup; GNU native elapsed times cover the bounded timeout supervisor and child lifetime.",
      "GNU time user+system CPU includes the native CLI, timeout supervisor and waited descendants. User/system/elapsed fields each have 10 ms display resolution; no sub-resolution claim or parallel occupancy claim.",
      "Resource max RSS is the waited process/child maximum, not simultaneous aggregate RSS/PSS. No shipping-profile conclusion.",
    ],
  };
  writeJson(join(out, "report.json"), report);
  const summary = [
    "# Frozen script-binding CPU attribution investigation",
    "",
    `Base ${source.base}; candidate ${source.head}. Twelve balanced four-arm blocks per lane.`,
    "",
    "| Lane | Outer elapsed | Same-binary elapsed | Native CPU | Same-binary CPU | Native child elapsed | Same-binary child elapsed |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...results.map(
      (row) =>
        `| ${row.id} | ${((row.medianPairedRatio - 1) * 100).toFixed(3)}% | ${((row.medianControlPairedRatio - 1) * 100).toFixed(3)}% | ${((row.cpuSummary.medianPairedRatio - 1) * 100).toFixed(3)}% | ${((row.cpuSummary.medianControlPairedRatio - 1) * 100).toFixed(3)}% | ${((row.childWallSummary.medianPairedRatio - 1) * 100).toFixed(3)}% | ${((row.childWallSummary.medianControlPairedRatio - 1) * 100).toFixed(3)}% |`,
    ),
    "",
    ...report.limitations.map((line) => `- ${line}`),
    "",
  ].join("\n");
  writeFileSync(join(out, "summary.md"), summary);
  console.log(summary);
}
