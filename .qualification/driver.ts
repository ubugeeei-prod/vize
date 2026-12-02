import { readJson, isBinaryRecords, isSourceRecords, isSchedule, isKernel } from "./schema.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus, platform, release, arch, tmpdir } from "node:os";
import path from "node:path";
import { invoke } from "./invoke.ts";
import { observationEnvironment } from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { runFullCli } from "./full-cli.ts";
import { assertRandomPlan, Random } from "./rng.ts";
import { median, sha, type BinaryRecord, type Side, type SourceRecord } from "./types.ts";
import { bindNormalArtifact, negativeScope, type NegativeWorkload } from "./scoped-status.ts";

type Label = "A1" | "A2" | "B";
type Timed = { nanos: number };
type Kernel = Timed & { packet: string; iterations: number };
type CliPacket = { status: number; stdout: string; stderr: string };
type CliSample = Timed & { peakRssKiB: number; packet: CliPacket };
type CliBatch = Timed & { peakRssKiB: number; launches: CliSample[] };
type Triplet<T extends Timed> = { index: number; order: Label[]; iterations?: number } & Record<
  Label,
  T
>;

const output = path.resolve("evidence");
const records = readJson(path.join(output, "binaries.json"), isBinaryRecords);
const sourceRecords = readJson(path.join(output, "sources.json"), isSourceRecords);
const normalArtifacts = {
  base: bindNormalArtifact("base", records.base.cli, sourceRecords.base),
  head: bindNormalArtifact("head", records.head.cli, sourceRecords.head),
};
const plan = readJson(".qualification/frozen-schedule.json", isSchedule);
writeFileSync(
  path.join(output, "frozen-schedule.json"),
  readFileSync(".qualification/frozen-schedule.json"),
);
const fixture = mkdtempSync(path.join(tmpdir(), "vize-project-discovery-"));
const raw: unknown[] = [];
const summaries: {
  name: string;
  kind: string;
  summary: ReturnType<typeof summary> & {
    baseMedianPeakRssKiB?: number;
    headMedianPeakRssKiB?: number;
  };
}[] = [];
let kernelCall = 0;
const decode = new TextDecoder("utf-8", { fatal: true });
assertRandomPlan();

function write(filename: string, text = "{}"): void {
  mkdirSync(path.dirname(filename), { recursive: true });
  writeFileSync(filename, text);
}

function bootstrap(values: number[]): [number, number] {
  const randomizer = new Random(8416874);
  const samples = Array.from({ length: 10000 }, () =>
    median(
      Array.from(
        { length: values.length },
        () => values[Math.floor(randomizer.random() * values.length)]!,
      ),
    ),
  ).sort((a, b) => a - b);
  return [samples[249]!, samples[9749]!];
}

function summary<T extends Timed>(rows: Triplet<T>[]) {
  const ratios = rows.map((row) => row.B.nanos / ((row.A1.nanos + row.A2.nanos) / 2));
  const controls = rows.map((row) => row.A2.nanos / row.A1.nanos);
  return {
    pairs: rows.length,
    candidateToControlMeanMedian: median(ratios),
    candidateRatioMedian95PercentBootstrapCI: bootstrap(ratios),
    sameBinaryRatioMedian: median(controls),
    sameBinaryRatioMedian95PercentBootstrapCI: bootstrap(controls),
    baseMedianNanos: median(rows.flatMap((row) => [row.A1.nanos, row.A2.nanos])),
    headMedianNanos: median(rows.map((row) => row.B.nanos)),
    ratios,
    sameBinaryRatios: controls,
  };
}

function triplet<T extends Timed>(
  index: number,
  order: Label[],
  run: (label: Label) => T,
  iterations?: number,
): Triplet<T> {
  const measured = {} as Record<Label, T>;
  for (const label of order) measured[label] = run(label);
  assert.ok(measured.A1 && measured.A2 && measured.B);
  return { index, order, ...(iterations === undefined ? {} : { iterations }), ...measured };
}

function roundEven(value: number): number {
  const floor = Math.floor(value);
  return value - floor === 0.5 ? floor + (floor % 2) : Math.round(value);
}

function retain(
  item: { name: string; kind: string; summary: ReturnType<typeof summary> },
  packet: unknown,
): void {
  summaries.push(item);
  raw.push(packet);
  writeFileSync(path.join(output, "observations.json"), JSON.stringify(raw, null, 2) + "\n");
  process.stdout.write(`${item.name} ${JSON.stringify(item.summary)}\n`);
}

try {
  const tsroot = path.join(fixture, "typescript");
  const jsroot = path.join(fixture, "javascript");
  const empty = path.join(fixture, "empty");
  const invalid = path.join(fixture, "invalid");
  for (const root of [tsroot, jsroot, empty, invalid])
    mkdirSync(path.join(root, "deep/".repeat(12), "src"), { recursive: true });
  write(path.join(tsroot, "tsconfig.json"), '{"files":[],"include":[]}');
  write(path.join(jsroot, "jsconfig.json"), '{"files":[],"include":[]}');
  write(path.join(tsroot, "nested/jsconfig.json"));
  mkdirSync(path.join(invalid, "tsconfig.json"));
  write(path.join(invalid, "jsconfig.json"));
  const deep = (root: string) => path.join(root, "deep/".repeat(12), "src/value.ts");
  const scenarios: [string, string, string, string][] = [
    ["command-deep-ts", "command", deep(tsroot), tsroot],
    ["bounded-deep-ts", "bounded", deep(tsroot), tsroot],
    ["session-deep-ts", "session", deep(tsroot), tsroot],
    ["command-nearest-js", "command", path.join(tsroot, "nested/src/value.ts"), tsroot],
    ["command-deep-js", "command", deep(jsroot), jsroot],
    ["session-js-shell", "session", deep(jsroot), jsroot],
    ["bounded-miss", "bounded", deep(empty), empty],
    ["session-miss", "session", deep(empty), empty],
    ["bounded-outside", "bounded", deep(tsroot), jsroot],
    ["directory-invalid", "directory", invalid, invalid],
    [
      "constructor-relative",
      "constructor-relative",
      path.join(tsroot, "settings/vite.config.mjs"),
      tsroot,
    ],
    [
      "constructor-absolute",
      "constructor-absolute",
      path.join(tsroot, "settings/vite.config.mjs"),
      tsroot,
    ],
    [
      "constructor-unrooted",
      "constructor-unrooted",
      path.join(tsroot, "settings/vite.config.mjs"),
      tsroot,
    ],
    ["admission-relative", "admission-relative", path.join(tsroot, "settings"), tsroot],
    ["admission-absolute", "admission-absolute", path.join(tsroot, "settings"), tsroot],
    ["admission-none", "admission-none", path.join(tsroot, "settings"), tsroot],
  ];
  for (const [name, operation, source, root] of scenarios) {
    function probe(side: Side, count: number): Kernel {
      const result = spawnSync(
        path.join(output, `${side}-probe`),
        [operation, source, root, String(count)],
        { timeout: 30000 },
      );
      const owner = path.join(output, "kernel-raw", String(kernelCall++));
      mkdirSync(owner, { recursive: true });
      writeFileSync(path.join(owner, "stdout.bin"), result.stdout ?? Buffer.alloc(0));
      writeFileSync(path.join(owner, "stderr.bin"), result.stderr ?? Buffer.alloc(0));
      writeFileSync(
        path.join(owner, "invocation.json"),
        JSON.stringify(
          {
            scenario: name,
            side,
            count,
            status: result.status,
            signal: result.signal,
            error: result.error?.message ?? null,
          },
          null,
          2,
        ) + "\n",
      );
      assert.equal(result.error, undefined);
      assert.equal(result.signal, null);
      assert.equal(result.status, 0, `${name} ${side}: ${decode.decode(result.stderr)}`);
      assert.equal(result.stderr.length, 0);
      const packet: unknown = JSON.parse(decode.decode(result.stdout));
      assert(isKernel(packet), "invalid kernel packet");
      assert.equal(packet.iterations, count);
      assert.ok(Number.isSafeInteger(packet.nanos) && packet.nanos > 0);
      return packet;
    }
    const packet = probe("base", 1).packet;
    assert.equal(probe("head", 1).packet, packet, `${name}: initial output changed`);
    const calibration = probe("base", 1000);
    const count = Math.max(
      1000,
      Math.min(200000000, roundEven((120000000 / calibration.nanos) * 1000)),
    );
    for (const side of ["base", "head"] as const) assert.equal(probe(side, count).packet, packet);
    const rows = plan.kernel[name]!.map((order, index) =>
      triplet(
        index,
        order,
        (label) => {
          const measured = probe(label === "B" ? "head" : "base", count);
          assert.equal(measured.packet, packet, `${name} ${index} ${label}`);
          return measured;
        },
        count,
      ),
    );
    const item = {
      name,
      kind: "bench-only-cargo-example-source-bound-diagnostic",
      operation,
      path: source,
      boundary: root,
      packet,
      triplets: rows,
      summary: summary(rows),
    };
    retain({ name, kind: item.kind, summary: item.summary }, item);
  }

  const cliScenarios: [NegativeWorkload, string, string[]][] = [
    ["cli-empty-typescript", tsroot, ["check", "--no-config", "--quiet"]],
    ["cli-deep-typescript", path.dirname(deep(tsroot)), ["check", "--no-config", "--quiet"]],
    ["cli-empty-javascript", jsroot, ["check", "--no-config", "--quiet"]],
    [
      "cli-invalid-selected",
      invalid,
      ["check", "--no-config", "--quiet", "--tsconfig", "tsconfig.json"],
    ],
  ];
  for (const [name, cwd, args] of cliScenarios) {
    const declaredNegative = {
      base: negativeScope(fixture, name, normalArtifacts.base),
      head: negativeScope(fixture, name, normalArtifacts.head),
    };
    function cli(side: Side, index: string): CliSample {
      const env = observationEnvironment(1);
      env.GOMAXPROCS = "8";
      return invoke({
        binary: records[side].cli.path,
        args,
        cwd,
        env,
        owner: path.join(output, "discovery-cli-raw", name, side, index),
        negativeOutcome: declaredNegative[side],
      });
    }
    const baseline = cli("base", "initial");
    const candidate = cli("head", "initial");
    assert.deepEqual(baseline.packet, candidate.packet, name);
    const packet = baseline.packet;
    const rows = plan.discoveryCli[name]!.map((order, index) =>
      triplet<CliBatch>(index, order, (label) => {
        const side = label === "B" ? "head" : "base";
        const samples = Array.from({ length: 8 }, (_, repeat) =>
          cli(side, `${index}-${label}-${repeat}`),
        );
        for (const sample of samples)
          assert.deepEqual(sample.packet, packet, `${name} ${index} ${label}`);
        return {
          nanos: samples.reduce((sum, sample) => sum + sample.nanos, 0),
          peakRssKiB: Math.max(...samples.map((sample) => sample.peakRssKiB)),
          launches: samples,
        };
      }),
    );
    const result = {
      ...summary(rows),
      baseMedianPeakRssKiB: median(rows.flatMap((row) => [row.A1.peakRssKiB, row.A2.peakRssKiB])),
      headMedianPeakRssKiB: median(rows.map((row) => row.B.peakRssKiB)),
    };
    const item = {
      name,
      kind: "actual-normal-release-cli",
      cwd,
      args,
      packet,
      triplets: rows,
      summary: result,
    };
    retain({ name, kind: item.kind, summary: item.summary }, item);
  }
  const full = await runFullCli();
  raw.push(...full.raw);
  summaries.push(...full.summaries);
  writeFileSync(path.join(output, "observations.json"), JSON.stringify(raw, null, 2) + "\n");
  const names = [
    "RUNNER_NAME",
    "RUNNER_OS",
    "RUNNER_ARCH",
    "GITHUB_RUN_ID",
    "GITHUB_RUN_ATTEMPT",
    "GITHUB_SHA",
  ];
  const final = {
    frozenScheduleSha256: sha(readFileSync(".qualification/frozen-schedule.json")),
    schema: "vize.project-discovery.qualification",
    version: 1,
    sources: readJson(path.join(output, "sources.json"), isSourceRecords),
    binaries: records,
    seed: 20261203,
    tripletsPerScenario: 18,
    positionCounts: { A1: [6, 6, 6], A2: [6, 6, 6], B: [6, 6, 6] },
    functionalPacketComparison:
      "all exact; every complete kernel/whole-CLI packet checked on every sample",
    performanceVerdict:
      "observations only; requires root review of candidate effects and same-binary controls, no percentage waiver",
    platform: `${platform()} ${release()} ${arch()}`,
    cpuCount: cpus().length,
    runner: Object.fromEntries(names.map((name) => [name, process.env[name] ?? null])),
    summaries,
  };
  writeFileSync(path.join(output, "qualification.json"), JSON.stringify(final, null, 2) + "\n");
} finally {
  assert.ok(fixture.startsWith(path.join(tmpdir(), "vize-project-discovery-")));
  rmSync(fixture, { recursive: true, force: true });
}
