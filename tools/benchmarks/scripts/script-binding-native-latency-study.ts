/** Final-source direct quiet CLI timings; never replaces any prior observation. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { makeTasks } from "./compare-pr-lanes.ts";
import { verifyObservationBindings } from "./pr-performance-observation-binding.ts";
import {
  assertFileCoverage,
  checkPacket,
  qualifyCheck,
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
import { latencyOrders } from "./script-binding-latency-study.ts";

type Arm = (typeof latencyOrders)[number][number];
type SourcePair = { base: string; head: string };
type NativeLatencyPlan = {
  schema: "vize.native-latency-plan";
  version: 1;
  source: SourcePair;
  lane: "check-max";
  blocks: 32;
  corpusSfcFiles: 1000;
};

export function nativeLatencyPlan(value: unknown, source: SourcePair): NativeLatencyPlan {
  assert.ok(value && typeof value === "object" && !Array.isArray(value));
  const plan = value as NativeLatencyPlan;
  assert.deepEqual(Object.keys(plan).sort(), [
    "blocks",
    "corpusSfcFiles",
    "lane",
    "schema",
    "source",
    "version",
  ]);
  assert.equal(plan.schema, "vize.native-latency-plan");
  assert.equal(plan.version, 1);
  assert.equal(plan.blocks, 32);
  assert.equal(plan.corpusSfcFiles, 1000);
  assert.equal(plan.lane, "check-max");
  assert.deepEqual(
    plan.source,
    source,
    "the precommitted plan must name the exact comparison sources",
  );
  for (const side of ["base", "head"] as const) assert.match(source[side], /^[a-f0-9]{40}$/u);
  assert.notEqual(source.base, source.head);
  return plan;
}

export function nativeLatencySummary(samples: Record<Arm, number[]>) {
  for (const values of Object.values(samples)) {
    assert.equal(values.length, 32);
    assert.ok(values.every((n) => Number.isFinite(n) && n > 0));
  }
  const median = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return (sorted[15] + sorted[16]) / 2;
  };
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

export function committedNativeLatencyPlan(options: {
  plan: string;
  source: SourcePair;
  driver: string;
  driverRoot: string;
}) {
  assert.match(options.driver, /^[a-f0-9]{40}$/u);
  const plan = nativeLatencyPlan(JSON.parse(readFileSync(options.plan, "utf8")), options.source);
  const planSha256 = sha256(options.plan);
  const planPathAtDriver = relative(options.driverRoot, resolve(options.plan));
  assert.ok(!planPathAtDriver.startsWith("..") && planPathAtDriver.length > 0);
  const git = (args: string[]) => {
    const result = spawnSync("git", ["-C", options.driverRoot, ...args]);
    assert.ifError(result.error);
    assert.equal(result.status, 0, "freeze the plan in the driver commit before dispatch");
    return result.stdout;
  };
  assert.equal(git(["rev-parse", "HEAD"]).toString().trim(), options.driver);
  assert.deepEqual(
    git(["show", `${options.driver}:${planPathAtDriver}`]),
    readFileSync(options.plan),
  );
  return { plan, planSha256, planPathAtDriver };
}

export function collectNativeLatencyStudy(options: {
  baseBin: string;
  headBin: string;
  baseSource: string;
  headSource: string;
  inputDir: string;
  out: string;
  backend: string | null;
  vueDir: string | null;
  buildReceipts: string | null;
  plan: string;
}) {
  assert.equal(process.platform, "linux");
  const source = { base: options.baseSource, head: options.headSource };
  const driver = process.env.DRIVER_SHA;
  assert.match(driver ?? "", /^[a-f0-9]{40}$/u);
  const driverRoot = fileURLToPath(new URL("../../../", import.meta.url));
  const { plan, planSha256, planPathAtDriver } = committedNativeLatencyPlan({
    plan: options.plan,
    source,
    driver: driver!,
    driverRoot,
  });
  assert.ok(options.backend && options.vueDir && options.buildReceipts);
  const input = resolve(options.inputDir),
    out = resolve(options.out);
  assert.ok(!existsSync(out), "never replace an earlier observation");
  assert.ok(relative(input, out).startsWith(".."));
  mkdirSync(out, { recursive: true });
  copyFileSync(options.plan, join(out, "frozen-plan.json"));
  const corpus = corpusInventory(input);
  assert.equal(corpus.sfcFiles.length, plan.corpusSfcFiles);
  writeJson(join(out, "corpus.json"), corpus);
  const binaries = {
    base: binaryEvidence(resolve(options.baseBin), join(out, "versions/base"), 120000),
    head: binaryEvidence(resolve(options.headBin), join(out, "versions/head"), 120000),
  };
  const backend = binaryEvidence(resolve(options.backend), join(out, "versions/backend"), 120000);
  mkdirSync(join(out, "executables"));
  for (const [name, binary] of Object.entries({ ...binaries, backend })) {
    copyFileSync(binary.path, join(out, "executables", name));
    assert.equal(sha256(join(out, "executables", name)), binary.sha256);
    assert.equal(binary.versionStatus, 0);
  }
  const binding = verifyObservationBindings(options.buildReceipts, source, binaries);
  writeJson(join(out, "binding.json"), binding);
  assert.ok(binding.qualified);
  const task = makeTasks(input, plan.lane)[0];
  assert.equal(task.id, plan.lane);
  const args = [...task.args, "--no-config", "--corsa-path", backend.path];
  const env = observationEnvironment("max");
  const correctness = Object.fromEntries(
    (["base", "head"] as const).map((side) => [
      side,
      qualifyCheck({
        binary: binaries[side].path,
        backend: backend.path,
        vueDir: options.vueDir,
        inputDir: input,
        out: join(out, "controls", side),
        expectedFiles: corpus.sfcFiles,
        threads: "max",
        args,
        env,
        timeoutMs: 120000,
      }),
    ]),
  );
  writeJson(join(out, "correctness.json"), correctness);
  assert.ok(correctness.base.qualified && correctness.head.qualified);
  assert.deepEqual(correctness.base.baseline, correctness.head.baseline);
  const samples: Record<Arm, number[]> = { base: [], head: [], controlA: [], controlB: [] };
  const raw = [];
  for (let block = -1; block < 32; block++) {
    for (const arm of latencyOrders[block < 0 ? 0 : block % 4]) {
      const side = arm === "head" ? "head" : "base";
      const run = runObservation({
        executable: binaries[side].path,
        args,
        cwd: input,
        env,
        rawDir: join(out, "raw", `${block}-${arm}`),
        timeoutMs: 120000,
      });
      raw.push({ block, arm, side, ...run.receipt });
      writeJson(join(out, "raw.json"), raw);
      assert.ok(invocationSucceeded(run, true), `native task ${block}/${arm} failed`);
      assert.equal(run.receipt.status, correctness[side].baseline!.errorCount ? 1 : 0);
      assert.ok(typeof run.receipt.wallMs === "number" && run.receipt.wallMs > 0);
      if (block >= 0) samples[arm].push(run.receipt.wallMs);
    }
  }
  assert.equal(raw.length, 132);
  for (const side of ["base", "head"] as const) {
    const after = runObservation({
      executable: binaries[side].path,
      args: [...args, "--format", "json"],
      cwd: input,
      env,
      rawDir: join(out, "post", side),
      timeoutMs: 120000,
    });
    assert.ok(invocationSucceeded(after, true));
    const packet = checkPacket(after.stdout);
    assertFileCoverage(packet, corpus.sfcFiles);
    assert.equal(after.receipt.status, packet.errorCount ? 1 : 0);
    assert.deepEqual(packet, correctness.base.baseline);
  }
  assert.equal(corpusInventory(input).sha256, corpus.sha256);
  assert.equal(sha256(options.plan), planSha256);
  for (const binary of [...Object.values(binaries), backend])
    assert.equal(sha256(binary.path), binary.sha256);
  const report = {
    schema: "vize.script-binding-native-latency-study",
    version: 1,
    advisory: true,
    failOnRegression: false,
    source,
    driver,
    planPathAtDriver,
    plan,
    planSha256,
    blocks: 32,
    warmups: 4,
    orders: latencyOrders,
    binaries,
    backend,
    corpusSha256: corpus.sha256,
    raw,
    samples,
    ...nativeLatencySummary(samples),
    limitations: [
      "Direct original quiet CLI with the ordinary collector's process-group timeout and independent empty supported caches. No GNU time, CPU supervisor, tracing or instruction instrumentation.",
      "All32 fixed position-balanced four-arm blocks and all4 warmups remain. Same-base-ELF controls use one identical executable; no filtering, adaptive stopping or new acceptance threshold.",
      "Position balance does not imply randomized or carryover-independent trials. All original per-block ratios remain available.",
      "Complete diagnostic packets and four invalid/repair classes plus the full-corpus plant run outside quiet timing. Virtual cache input snapshots are absent.",
      "This source-bound elapsed observation leaves all prior adverse cohorts intact. It does not qualify CPU, aggregate RSS/PSS, allocations, shipping profiles or whole Davinci admission.",
    ],
  };
  writeJson(join(out, "report.json"), report);
  const summary = `# Frozen native check-max latency\n\nBase ${source.base}; head ${source.head}.\n\n32 blocks, four arms, four warmups.\n\nMedian paired change: ${((report.medianPairedRatio - 1) * 100).toFixed(6)}%. Same-base-ELF control: ${((report.medianControlPairedRatio - 1) * 100).toFixed(6)}%.\n\n${report.limitations.map((s) => `- ${s}`).join("\n")}\n`;
  writeFileSync(join(out, "summary.md"), summary);
  console.log(summary);
}
