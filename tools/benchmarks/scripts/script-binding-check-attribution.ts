/** Frozen check-max attribution. Instrumented observations never establish latency acceptance. */
import assert from "node:assert/strict";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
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
import { callgrindInstructions } from "./script-binding-instruction-study.ts";
import { latencyOrders } from "./script-binding-latency-study.ts";

export function checkerExecutions(trace: string, backend: string) {
  const executions = [];
  for (const line of trace.split("\n")) {
    // -ff gives each task its own file; accept only completed successful execs.
    const match = /^(\d+\.\d+) execve\(("(?:[^"\\]|\\.)*"), \[(.*?)\], .*\)\s+= 0(?:\s|$)/u.exec(
      line,
    );
    if (!match || JSON.parse(match[2]) !== backend) continue;
    const args = JSON.parse(`[${match[3]}]`) as string[];
    const project = args.indexOf("--project"),
      checkers = args.indexOf("--checkers");
    if (project < 0) continue; // Version/feature probes remain in the original trace.
    assert.ok(checkers >= 0 && /^[1-9][0-9]*$/u.test(args[checkers + 1] ?? ""));
    assert.ok(args[project + 1]);
    const exit = /^(\d+\.\d+) \+\+\+ exited with ([0-9]+) \+\+\+/mu.exec(trace);
    executions.push({
      args,
      project: args[project + 1],
      checkers: Number(args[checkers + 1]),
      startedUnixSeconds: Number(match[1]),
      exitedUnixSeconds: exit ? Number(exit[1]) : null,
      exitStatus: exit ? Number(exit[2]) : null,
      tracedLifetimeSeconds: exit ? Number(exit[1]) - Number(match[1]) : null,
    });
  }
  return executions;
}

export function rootCallgrind(rawDir: string, stderr: string) {
  const pid = /^==([0-9]+)== Callgrind, a call-graph generating cache profiler/mu.exec(stderr)?.[1];
  assert.ok(pid, "original profiler must identify its root process");
  const file = join(rawDir, `callgrind.${pid}`);
  const profile = readFileSync(file, "utf8");
  assert.match(profile, new RegExp(`^pid: ${pid}$`, "mu"));
  return {
    pid: Number(pid),
    file,
    sha256: sha256(file),
    instructions: callgrindInstructions(profile),
  };
}

export function collectCheckAttribution(options: {
  baseBin: string;
  headBin: string;
  baseSource: string;
  headSource: string;
  inputDir: string;
  out: string;
  backend: string | null;
  vueDir: string | null;
  buildReceipts: string | null;
  blocks: number;
}) {
  assert.equal(process.platform, "linux");
  assert.equal(options.blocks, 4);
  assert.ok(options.backend && options.vueDir && options.buildReceipts);
  const source = { base: options.baseSource, head: options.headSource };
  assert.deepEqual(source, {
    base: "437353f1b4f454ec78d83c460d8979adddede600",
    head: "dc1e3e5350594591a5e531c29c92ccf682e21713",
  });
  const input = resolve(options.inputDir),
    out = resolve(options.out),
    backendPath = resolve(options.backend);
  assert.ok(!existsSync(out), "never overwrite observations");
  assert.ok(relative(input, out).startsWith(".."));
  mkdirSync(out, { recursive: true });
  const corpus = corpusInventory(input);
  assert.equal(corpus.sfcFiles.length, 1000);
  writeJson(join(out, "corpus.json"), corpus);
  const binaries = {
    base: binaryEvidence(resolve(options.baseBin), join(out, "versions/base"), 120000),
    head: binaryEvidence(resolve(options.headBin), join(out, "versions/head"), 120000),
  };
  const backend = binaryEvidence(backendPath, join(out, "versions/backend"), 120000);
  for (const binary of [...Object.values(binaries), backend])
    assert.equal(binary.versionStatus, 0);
  const binding = verifyObservationBindings(options.buildReceipts, source, binaries);
  assert.ok(binding.qualified);
  writeJson(join(out, "binding.json"), binding);
  mkdirSync(join(out, "executables"));
  for (const [name, binary] of Object.entries({ ...binaries, backend })) {
    copyFileSync(binary.path, join(out, "executables", name));
    assert.equal(sha256(join(out, "executables", name)), binary.sha256);
  }
  const tools = {
    valgrind: binaryEvidence("/usr/bin/valgrind", join(out, "versions/valgrind"), 120000),
    strace: binaryEvidence("/usr/bin/strace", join(out, "versions/strace"), 120000),
  };
  for (const tool of Object.values(tools)) assert.equal(tool.versionStatus, 0);
  const task = makeTasks(input, "check-max")[0];
  assert.equal(task.id, "check-max");
  const env = observationEnvironment("max");
  const args = [...task.args, "--no-config", "--corsa-path", backendPath];
  const controls = Object.fromEntries(
    (["base", "head"] as const).map((side) => [
      side,
      qualifyCheck({
        binary: binaries[side].path,
        backend: backendPath,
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
  const observedArgs = [...args, "--format", "json"];
  const raw: Record<string, unknown>[] = [];
  const samples: Record<string, number[]> = { base: [], head: [], controlA: [], controlB: [] };
  const census = [];
  // One four-arm process census, then the fixed four balanced instruction blocks.
  for (const mode of ["process", "instructions"] as const) {
    for (let block = 0; block < (mode === "process" ? 1 : 4); block++) {
      for (const arm of latencyOrders[block]) {
        const side = arm === "head" ? "head" : "base";
        const rawDir = join(out, "raw", mode, `${block}-${arm}`);
        const tool = mode === "process" ? tools.strace : tools.valgrind;
        const toolArgs =
          mode === "process"
            ? [
                "-ff",
                "-ttt",
                "-T",
                "-s",
                "8192",
                "-e",
                "trace=%process",
                "-o",
                join(rawDir, "process"),
              ]
            : [
                "--tool=callgrind",
                "--trace-children=no",
                "--cache-sim=no",
                "--branch-sim=no",
                "--error-exitcode=125",
                `--callgrind-out-file=${join(rawDir, "callgrind.%p")}`,
              ];
        const invocation = runObservation({
          executable: tool.path,
          args: [...toolArgs, binaries[side].path, ...observedArgs],
          cwd: input,
          env,
          rawDir,
          timeoutMs: 600000,
          cacheSnapshot: join(rawDir, "cache-snapshot"),
        });
        raw.push({ mode, block, arm, side, ...invocation.receipt });
        writeJson(join(out, "raw.json"), raw);
        assert.ok(invocationSucceeded(invocation, true), `${mode}/${block}/${arm}`);
        const packet = checkPacket(invocation.stdout);
        assertFileCoverage(packet, corpus.sfcFiles);
        assert.deepEqual(
          packet,
          controls.base.baseline,
          "instrumentation must retain the complete packet",
        );
        assert.equal(invocation.receipt.status, packet.errorCount ? 1 : 0);
        if (mode === "instructions") {
          const profile = rootCallgrind(rawDir, invocation.stderr);
          samples[arm].push(profile.instructions);
          writeJson(join(rawDir, "root-profile.json"), profile);
        } else {
          const processes = readdirSync(rawDir)
            .filter((name) => /^process\.[0-9]+$/u.test(name))
            .flatMap((name) =>
              checkerExecutions(readFileSync(join(rawDir, name), "utf8"), backendPath).map(
                (execution) => ({ trace: name, ...execution }),
              ),
            );
          assert.ok(
            processes.length > 0,
            "original traces must identify actual checker invocations",
          );
          census.push({ arm, side, rawDir, processes });
          writeJson(join(out, "process-census.json"), census);
        }
      }
    }
  }
  const post = Object.fromEntries(
    (["base", "head"] as const).map((side) => {
      const run = runObservation({
        executable: binaries[side].path,
        args: observedArgs,
        cwd: input,
        env,
        rawDir: join(out, "post", side),
        timeoutMs: 120000,
      });
      assert.ok(invocationSucceeded(run, true));
      const packet = checkPacket(run.stdout);
      assert.deepEqual(packet, controls.base.baseline);
      return [side, packet];
    }),
  );
  writeJson(join(out, "post-packets.json"), post);
  assert.equal(corpusInventory(input).sha256, corpus.sha256);
  for (const binary of [...Object.values(binaries), backend, ...Object.values(tools)])
    assert.equal(sha256(binary.path), binary.sha256);
  const pairedRatios = samples.base.map((value, i) => samples.head[i] / value);
  const controlPairedRatios = samples.controlA.map((value, i) => samples.controlB[i] / value);
  const limitations = [
    "Attribution only: neither Callgrind nor strace elapsed time is native latency acceptance.",
    "Callgrind counts the original root Rust process and its threads. Exec children are uninstrumented; pre-exec child-side work is outside this root count.",
    "Ordinary libc dispatch remains enabled; fixed-guest stage budgets are separate.",
    "Process census is one four-arm block. Lifetimes contain ptrace overhead and are not CPU or native elapsed measurements.",
    "Cache snapshots preserve regular bytes and symlink targets without following links. They need independent analysis before claiming virtual-input equality.",
    "The diagnostic adds full JSON reporting to the normal check-max arguments and verifies every complete packet before and after observation.",
    "No adverse earlier sample is removed, no threshold changed, and no speedup or parity claim follows from successful collection.",
    "Valgrind trace-children scope: https://valgrind.org/docs/manual/manual-core.html#opt.trace-children",
  ];
  const report = {
    schema: "vize.script-binding-check-attribution",
    version: 1,
    source,
    driver: process.env.DRIVER_SHA,
    binding,
    binaries,
    backend,
    tools,
    corpusSha256: corpus.sha256,
    orders: latencyOrders,
    raw,
    census,
    samples,
    pairedRatios,
    controlPairedRatios,
    limitations,
  };
  writeJson(join(out, "report.json"), report);
  const summary = [
    "# Check-max attribution",
    "",
    `Base ${source.base}; head ${source.head}.`,
    "",
    `Retained ${raw.length} instrumented invocations, all complete check packets, exact executables and disposable-cache snapshots.`,
    "",
    `Root-process instruction ratios: ${JSON.stringify(pairedRatios)}.`,
    `Same-binary control ratios: ${JSON.stringify(controlPairedRatios)}.`,
    "",
    ...limitations.map((line) => `- ${line}`),
    "",
  ].join("\n");
  writeFileSync(join(out, "summary.md"), summary);
  console.log(summary);
}
