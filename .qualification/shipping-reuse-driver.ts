/** New observations contain only the eleven actual normal-CLI workloads. */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus, platform, release, arch, tmpdir } from "node:os";
import path from "node:path";
import { readJson, isSchedule } from "./schema.ts";
import { invoke, type NativeSample } from "./transactional-invoke.ts";
import { observationEnvironment } from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { runFullCli } from "./full-cli.ts";
import { summary, type Label, type Triplet } from "./metrics.ts";
import { median, sha, type Side } from "./types.ts";
import { negativeScope, type NegativeWorkload } from "./scoped-status.ts";
import { PRODUCER, readReusedRecords, bindReusedNormalArtifact } from "./reuse-producer.ts";
import { readNativeGates } from "./reuse-native-gates.ts";
import { reconcileShippingCounts } from "./reuse-counts.ts";

type Batch = { nanos: number; peakRssKiB: number; launches: NativeSample[] };
const output = path.resolve("evidence"),
  records = readReusedRecords();
const normal = {
  base: bindReusedNormalArtifact("base", records.base),
  head: bindReusedNormalArtifact("head", records.head),
};
const plan = readJson(".qualification/frozen-schedule.json", isSchedule);
assert.equal(sha(readFileSync(".qualification/frozen-schedule.json")), PRODUCER.scheduleSha256);
readNativeGates();
writeFileSync(
  path.join(output, "inherited-frozen-27-schedule.json"),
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
let smallNativeCalls = 0;
function write(filename: string, text = "{}"): void {
  mkdirSync(path.dirname(filename), { recursive: true });
  writeFileSync(filename, text);
}
try {
  // This is byte-identical to the original frozen fixture construction.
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
  const scenarios: [NegativeWorkload, string, string[]][] = [
    ["cli-empty-typescript", tsroot, ["check", "--no-config", "--quiet"]],
    ["cli-deep-typescript", path.dirname(deep(tsroot)), ["check", "--no-config", "--quiet"]],
    ["cli-empty-javascript", jsroot, ["check", "--no-config", "--quiet"]],
    [
      "cli-invalid-selected",
      invalid,
      ["check", "--no-config", "--quiet", "--tsconfig", "tsconfig.json"],
    ],
  ];
  for (const [name, cwd, args] of scenarios) {
    const scopes = {
      base: negativeScope(fixture, name, normal.base),
      head: negativeScope(fixture, name, normal.head),
    };
    async function cli(side: Side, index: string): Promise<NativeSample> {
      const env = observationEnvironment(1);
      env.GOMAXPROCS = "8";
      smallNativeCalls++;
      return invoke({
        binary: records[side].cli.path,
        args,
        cwd,
        env,
        owner: path.join(output, "discovery-cli-raw", name, side, index),
        negativeOutcome: scopes[side],
      });
    }
    const baseline = await cli("base", "initial"),
      candidate = await cli("head", "initial");
    assert.deepEqual(baseline.packet, candidate.packet, name);
    const packet = baseline.packet;
    const schedule = plan.discoveryCli[name];
    assert(schedule && schedule.length === 18);
    const rows: Triplet<Batch>[] = [];
    for (const [index, order] of schedule.entries()) {
      const values = new Map<Label, Batch>();
      for (const label of order) {
        const side = label === "B" ? "head" : "base";
        const samples: NativeSample[] = [];
        for (let repeat = 0; repeat < 8; repeat++)
          samples.push(await cli(side, `${index}-${label}-${repeat}`));
        for (const sample of samples)
          assert.deepEqual(sample.packet, packet, `${name}/${index}/${label}`);
        values.set(label, {
          nanos: samples.reduce((sum, sample) => sum + sample.nanos, 0),
          peakRssKiB: Math.max(...samples.map((sample) => sample.peakRssKiB)),
          launches: samples,
        });
      }
      const A1 = values.get("A1"),
        A2 = values.get("A2"),
        B = values.get("B");
      assert(A1 && A2 && B);
      rows.push({ index, order, A1, A2, B });
      writeFileSync(
        path.join(output, `${name}-partial.json`),
        `${JSON.stringify(rows, null, 2)}\n`,
      );
    }
    const result = {
      ...summary(rows),
      baseMedianPeakRssKiB: median(rows.flatMap((row) => [row.A1.peakRssKiB, row.A2.peakRssKiB])),
      headMedianPeakRssKiB: median(rows.map((row) => row.B.peakRssKiB)),
    };
    const item = {
      name,
      kind: "actual-reused-normal-release-cli-negative-discovery",
      cwd,
      args,
      packet,
      triplets: rows,
      summary: result,
      nativeCorsaCredit: 0,
      witnessContract:
        "complete source-bound negative outcome; native buildinfo/receipt absence observed in all fresh supported roots",
    };
    raw.push(item);
    summaries.push({ name, kind: item.kind, summary: result });
    writeFileSync(
      path.join(output, "shipping-observations.json"),
      `${JSON.stringify(raw, null, 2)}\n`,
    );
    process.stdout.write(`${name} ${JSON.stringify(result)}\n`);
  }
  assert.equal(smallNativeCalls, 1736);
  const full = await runFullCli();
  assert.equal(full.raw.length, 7);
  raw.push(...full.raw);
  summaries.push(...full.summaries);
  assert.equal(raw.length, 11);
  writeFileSync(
    path.join(output, "shipping-observations.json"),
    `${JSON.stringify(raw, null, 2)}\n`,
  );
  readReusedRecords();
  reconcileShippingCounts();
  const metadata = {
    schema: "vize.project-discovery.shipping-reuse-observation",
    version: 1,
    producer: PRODUCER,
    localCopies: records,
    originalDiagnostics:
      "producer/contents/observations.json; all16 cases/raw944 retained unchanged, excluded from these shipping observations",
    unresolvedAdmissionRelativeDiagnostic: {
      ratio: 1.231438151496493,
      ci: [1.1972896930904728, 1.2446533548119616],
      state: "causal risk remains held; shipping observations cannot erase it",
    },
    frozen27ScheduleSha256: PRODUCER.scheduleSha256,
    measuredWorkloads: 11,
    tripletsPerWorkload: 18,
    measuredTriplets: 198,
    measuredRoleObservations: 594,
    measuredNativeCalls: 2106,
    smallMeasuredNativeCalls: 1728,
    fullMeasuredNativeCalls: 378,
    untimedActualCliCalls: {
      smallAnchors: 8,
      fullAnchors: 14,
      semanticQualification: 40,
      nativeControls: 4,
      buildArtifacts: 2,
      versionGates: 2,
      total: 70,
    },
    diagnosticProbesRerun: 0,
    newRustBuilds: 0,
    newZigBuilds: 0,
    normalElfByteChanges: 0,
    comparison:
      "all complete actual CLI packets checked; prospective raw-FD/foreground-timeout observer, all original2176nativecounts; build-duration/fmt-row normalizations only; original759/f29 observer timings not pooled; same-binary controls never establish equivalence",
    performanceVerdict:
      "descriptive observations only; no percentage waiver or median subtraction; slowing or uncertainty holds for root review",
    ready: false,
    merged: false,
    issueClosed: false,
    platform: `${platform()} ${release()} ${arch()}`,
    cpuCount: cpus().length,
    runner: Object.fromEntries(
      [
        "RUNNER_NAME",
        "RUNNER_OS",
        "RUNNER_ARCH",
        "GITHUB_RUN_ID",
        "GITHUB_RUN_ATTEMPT",
        "GITHUB_SHA",
      ].map((name) => [name, process.env[name] ?? null]),
    ),
    summaries,
  };
  writeFileSync(
    path.join(output, "shipping-observation.json"),
    `${JSON.stringify(metadata, null, 2)}\n`,
  );
} finally {
  assert(fixture.startsWith(path.join(tmpdir(), "vize-project-discovery-")));
  rmSync(fixture, { recursive: true, force: true });
}
