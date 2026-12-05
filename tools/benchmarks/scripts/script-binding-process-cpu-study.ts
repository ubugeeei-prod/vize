/** Fixed native CPU attribution; ordinary latency acceptance remains separate. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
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
import { nativeCpuUsage } from "./script-binding-cpu-study.ts";
import { latencyOrders, latencySummary } from "./script-binding-latency-study.ts";
import { processResourceStat } from "./process-resource-stat.ts";

type Arm = (typeof latencyOrders)[number][number];
const emptySamples = (): Record<Arm, number[]> => ({
  base: [],
  head: [],
  controlA: [],
  controlB: [],
});

export function collectProcessCpuStudy(options: {
  baseBin: string;
  headBin: string;
  baseSource: string;
  headSource: string;
  inputDir: string;
  out: string;
  backend: string | null;
  vueDir: string | null;
  buildReceipts: string | null;
  supervisor: string;
  pairs: number;
}) {
  assert.equal(process.platform, "linux");
  assert.equal(options.pairs, 12);
  assert.ok(options.backend && options.vueDir && options.buildReceipts);
  const source = { base: options.baseSource, head: options.headSource };
  assert.deepEqual(source, {
    base: "437353f1b4f454ec78d83c460d8979adddede600",
    head: "dc1e3e5350594591a5e531c29c92ccf682e21713",
  });
  const input = resolve(options.inputDir),
    out = resolve(options.out);
  assert.ok(!existsSync(out));
  assert.ok(relative(input, out).startsWith(".."));
  mkdirSync(out, { recursive: true });
  const corpus = corpusInventory(input);
  assert.equal(corpus.sfcFiles.length, 1000);
  writeJson(join(out, "corpus.json"), corpus);
  const binaries = {
    base: binaryEvidence(resolve(options.baseBin), join(out, "versions/base"), 120000),
    head: binaryEvidence(resolve(options.headBin), join(out, "versions/head"), 120000),
  };
  const backend = binaryEvidence(resolve(options.backend), join(out, "versions/backend"), 120000);
  const supervisor = binaryEvidence(
    resolve(options.supervisor),
    join(out, "versions/supervisor"),
    120000,
  );
  const observerSource = fileURLToPath(
    new URL("../observers/process-resource-supervisor.rs", import.meta.url),
  );
  const observerSourceSha256 = sha256(observerSource);
  copyFileSync(observerSource, join(out, "observer-source.rs"));
  const compiler = spawnSync("rustc", ["--version", "--verbose"], { encoding: "utf8" });
  assert.equal(compiler.status, 0);
  writeFileSync(join(out, "observer-rustc.txt"), compiler.stdout);
  const timer = binaryEvidence("/usr/bin/time", join(out, "versions/time"), 120000);
  for (const b of [...Object.values(binaries), backend, supervisor, timer])
    assert.equal(b.versionStatus, 0);
  const binding = verifyObservationBindings(options.buildReceipts, source, binaries);
  assert.ok(binding.qualified);
  writeJson(join(out, "binding.json"), binding);
  mkdirSync(join(out, "executables"));
  for (const [name, b] of Object.entries({ ...binaries, backend, supervisor })) {
    copyFileSync(b.path, join(out, "executables", name));
    assert.equal(sha256(join(out, "executables", name)), b.sha256);
  }
  const clock = spawnSync("/usr/bin/getconf", ["CLK_TCK"], { encoding: "utf8" });
  assert.equal(clock.status, 0);
  const ticksPerSecond = Number(clock.stdout.trim());
  assert.ok(Number.isSafeInteger(ticksPerSecond) && ticksPerSecond > 0);
  writeFileSync(join(out, "clock-ticks.txt"), clock.stdout);
  const task = makeTasks(input, "check-max")[0];
  assert.equal(task.id, "check-max");
  const env = observationEnvironment("max");
  const args = [...task.args, "--no-config", "--corsa-path", backend.path];
  const controls = Object.fromEntries(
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
  writeJson(join(out, "correctness.json"), controls);
  assert.ok(controls.base.qualified && controls.head.qualified);
  assert.deepEqual(controls.base.baseline, controls.head.baseline);
  const ownSamples = emptySamples(),
    childSamples = emptySamples(),
    totalSamples = emptySamples();
  const raw = [];
  for (let block = -1; block < 12; block++) {
    for (const arm of latencyOrders[block < 0 ? 0 : block % 4]) {
      const side = arm === "head" ? "head" : "base";
      const rawDir = join(out, "raw", `${block}-${arm}`),
        profileDir = join(rawDir, "cpu");
      const run = runObservation({
        executable: supervisor.path,
        args: [profileDir, binaries[side].path, ...args],
        cwd: input,
        env,
        rawDir,
        memory: true,
        timeoutMs: 120000,
      });
      assert.ok(invocationSucceeded(run, true), `CPU task ${block}/${arm} failed`);
      const originalStat = readFileSync(join(profileDir, "final-proc-stat.txt"), "utf8");
      const cpu = processResourceStat(originalStat, ticksPerSecond);
      const meta = JSON.parse(readFileSync(join(profileDir, "supervisor.json"), "utf8"));
      assert.equal(meta.pid, cpu.pid);
      assert.equal(meta.exitCode, run.receipt.status);
      assert.equal(meta.remainingTasks, 1);
      assert.equal(meta.state, "Z");
      assert.ok(cpu.ownCpuMs > 0 && cpu.waitedChildCpuMs > 0);
      assert.equal(run.receipt.status, controls[side].baseline!.errorCount ? 1 : 0);
      const gnu = nativeCpuUsage(readFileSync(join(rawDir, "gnu-time.txt"), "utf8"));
      assert.equal(gnu.exitCode, run.receipt.status);
      const totalCpuMs = cpu.ownCpuMs + cpu.waitedChildCpuMs;
      const gnuCpuMs = (gnu.userSeconds + gnu.systemSeconds) * 1000;
      // GNU time also accounts for the timeout/supervisor. Counter display/tick
      // rounding may reverse a few milliseconds; reject a materially missing tree.
      assert.ok(totalCpuMs <= gnuCpuMs + 4 * cpu.resolutionMs);
      assert.ok(gnuCpuMs - totalCpuMs < 1000, "observer/supervisor CPU must remain bounded");
      raw.push({ block, arm, side, cpu, gnu, meta, ...run.receipt });
      writeJson(join(out, "raw.json"), raw);
      if (block >= 0) {
        ownSamples[arm].push(cpu.ownCpuMs);
        childSamples[arm].push(cpu.waitedChildCpuMs);
        totalSamples[arm].push(totalCpuMs);
      }
    }
  }
  for (const side of ["base", "head"] as const) {
    const post = runObservation({
      executable: binaries[side].path,
      args: [...args, "--format", "json"],
      cwd: input,
      env,
      rawDir: join(out, "post", side),
      timeoutMs: 120000,
    });
    assert.ok(invocationSucceeded(post, true));
    const packet = checkPacket(post.stdout);
    assertFileCoverage(packet, corpus.sfcFiles);
    assert.deepEqual(packet, controls.base.baseline);
  }
  assert.equal(corpusInventory(input).sha256, corpus.sha256);
  for (const b of [...Object.values(binaries), backend, supervisor, timer])
    assert.equal(sha256(b.path), b.sha256);
  const limitations = [
    "CPU attribution only. A native Rust supervisor observes the unmodified CLI before wait reaps it; one millisecond polling and wrapper setup affect elapsed time.",
    "Process-wide utime/stime and waited-child cutime/cstime are original Linux proc counters, with the recorded CLK_TCK resolution. No below-resolution claim.",
    "Waited-child CPU is not exclusively Go unless the process census establishes that workload; it is not parallel occupancy, aggregate RSS or PSS.",
    "All12 predeclared balanced four-arm blocks and all4 warmups remain. Same-base-ELF controls are not another source build. No filtering, adaptive stopping or new performance threshold.",
    "The normal quiet check-max arguments and independent empty supported caches remain. Complete packets and invalid/repair controls run before and after profiling, outside quiet task observations.",
    "Native latency acceptance and prior adverse ordinary cohorts remain separate and unresolved. This study cannot clear a wall-time hold by itself.",
    "Field semantics: https://man7.org/linux/man-pages/man5/proc_pid_stat.5.html ; zombie lifetime: https://man7.org/linux/man-pages/man2/wait.2.html",
  ];
  const report = {
    schema: "vize.script-binding-process-cpu-study",
    version: 1,
    source,
    driver: process.env.DRIVER_SHA,
    pairs: 12,
    orders: latencyOrders,
    corpusSha256: corpus.sha256,
    binaries,
    backend,
    supervisor,
    observerSourceSha256,
    observerCompiler: compiler.stdout,
    timer,
    ticksPerSecond,
    raw,
    ownSamples,
    childSamples,
    totalSamples,
    ownSummary: latencySummary(ownSamples),
    childSummary: latencySummary(childSamples),
    totalSummary: latencySummary(totalSamples),
    limitations,
  };
  writeJson(join(out, "report.json"), report);
  const summary = [
    "# Process CPU attribution",
    "",
    `Base ${source.base}; head ${source.head}.`,
    "",
    "| CPU scope | Median paired change | Same-base-ELF control |",
    "| --- | ---: | ---: |",
    ...[
      ["Root process", report.ownSummary],
      ["Waited children", report.childSummary],
      ["Sum", report.totalSummary],
    ].map(([label, s]) => {
      const v = s as ReturnType<typeof latencySummary>;
      return `| ${label} | ${((v.medianPairedRatio - 1) * 100).toFixed(3)}% | ${((v.medianControlPairedRatio - 1) * 100).toFixed(3)}% |`;
    }),
    "",
    ...limitations.map((line) => `- ${line}`),
    "",
  ].join("\n");
  writeFileSync(join(out, "summary.md"), summary);
  console.log(summary);
}
