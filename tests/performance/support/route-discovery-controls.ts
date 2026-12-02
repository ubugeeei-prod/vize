// Source-bound owner admission controls. Raw process packets are never discarded.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { sha256, writeJson } from "./real-project-observation-rss.ts";
import { decode, runProcess } from "./control-process.ts";
import { freeze, frozen, initializeTarget, object, required } from "./route-discovery-custody.ts";

const profileTest =
  "corsa_bridge::vue_dependencies_alias::context::routes::profile::profile_route_discovery";
const workloads = ["runtime", "seed", "oversized", "unique", "repeat", "cap_miss"] as const;
const syntaxTests = [
  "exact_consumed_bytes_and_full_grammar_reuse_only_owned_occurrences",
  "partial_parse_and_unicode_keep_the_uncached_order_and_resolution_modes",
  "cache_limits_fall_back_to_fresh_parsing_without_losing_facts",
  "cache_and_source_clones_release_their_facts_with_the_discovery",
  "a_file_edit_after_read_cannot_certify_old_facts_for_the_next_read",
  "retained_source_byte_limit_keeps_later_inputs_correct",
  "retained_fact_byte_limit_keeps_rejected_and_retained_keys_correct",
  "identical_bytes_in_distinct_packages_keep_relative_edges_independent",
  "a_source_larger_than_retention_budget_stays_uncached_and_correct",
].map(
  (name) => "batch::virtual_project::package_route_reachability::sources::parses::tests::" + name,
);
const discoveryTests = [
  "newly_created_transitive_vue_is_visible_inside_one_discovery",
  "changed_transitive_source_cannot_reuse_an_earlier_positive_scan",
].map((name) => "corsa_bridge::vue_dependencies_alias::context::routes::reuse_tests::" + name);
type Slot = "A1" | "A2" | "B";
const orders: readonly (readonly Slot[])[] = [
  ["A1", "A2", "B"],
  ["A2", "B", "A1"],
  ["B", "A1", "A2"],
  ["B", "A2", "A1"],
  ["A2", "A1", "B"],
  ["A1", "B", "A2"],
];
interface Packet {
  schema: "vize.route-discovery-profile.v1";
  workload: string;
  elapsedNs: string;
  processHwmKiB: number;
  packet: string;
  scope: string;
}
function packet(file: string, workload: string): Packet {
  const row = object(JSON.parse(decode(fs.readFileSync(file))) as unknown);
  assert.equal(row.schema, "vize.route-discovery-profile.v1");
  assert.equal(row.workload, workload);
  assert.ok(typeof row.elapsedNs === "string" && /^[1-9]\d*$/u.test(row.elapsedNs));
  assert.ok(
    typeof row.processHwmKiB === "number" &&
      Number.isSafeInteger(row.processHwmKiB) &&
      row.processHwmKiB > 0,
  );
  assert.ok(typeof row.packet === "string" && row.packet.length > 0);
  assert.ok(typeof row.scope === "string" && row.scope.length > 0);
  return row as unknown as Packet;
}
function invoke(
  binary: string,
  fixture: string,
  output: string,
  workload: string,
  prepareOnly = false,
): void {
  runProcess(
    binary,
    [profileTest, "--exact", "--ignored", "--nocapture", "--test-threads=1"],
    output,
    {
      env: {
        ...process.env,
        VIZE_ROUTE_PROFILE_FIXTURE: fixture,
        VIZE_ROUTE_PROFILE_OUTPUT: output,
        VIZE_ROUTE_PROFILE_WORKLOAD: workload,
        VIZE_ROUTE_PROFILE_PREPARE_ONLY: prepareOnly ? "1" : "0",
      },
    },
  );
}
function verifyCorrectness(): void {
  const image = frozen(
    path.join(required("VIZE_ROUTE_FROZEN"), "candidate/receipt.json"),
    "candidate",
  );
  const output = path.join(required("VIZE_ROUTE_FROZEN"), "correctness");
  fs.mkdirSync(output, { recursive: false });
  const names = [...syntaxTests, ...discoveryTests];
  assert.equal(names.length, 11);
  const results: unknown[] = [];
  for (const [index, name] of names.entries()) {
    const destination = path.join(output, String(index));
    const result = runProcess(
      image.binary,
      [name, "--exact", "--nocapture", "--test-threads=1"],
      destination,
    );
    results.push({ name, destination });
    assert.match(
      result.stdout,
      /test result: ok\. 1 passed; 0 failed; 0 ignored;/u,
      name + " must actually execute exactly once",
    );
  }
  writeJson(path.join(output, "summary.json"), {
    expected: 11,
    passed: results.length,
    skipped: 0,
    image,
    results,
  });
}
function median(values: readonly number[]): number {
  assert.ok(values.length > 0);
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}
function estimate(values: readonly number[]) {
  let state = 0x60_9a_68_8;
  const draw = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state >>> 0;
  };
  const bootstraps: number[] = [];
  for (let drawIndex = 0; drawIndex < 10_000; drawIndex += 1) {
    bootstraps.push(median(values.map(() => values[draw() % values.length]!)));
  }
  bootstraps.sort((a, b) => a - b);
  return { median: median(values), low: bootstraps[250]!, high: bootstraps[9_749]! };
}
async function run(): Promise<void> {
  assert.equal(process.platform, "linux");
  const output = required("VIZE_ROUTE_RESULTS");
  fs.mkdirSync(output, { recursive: false });
  const images = {
    base: frozen(path.join(required("VIZE_ROUTE_FROZEN"), "base/receipt.json"), "base"),
    candidate: frozen(
      path.join(required("VIZE_ROUTE_FROZEN"), "candidate/receipt.json"),
      "candidate",
    ),
  };
  assert.notEqual(images.base.target, images.candidate.target, "independent target roots required");
  const fixture = path.join(output, "fixture");
  invoke(images.base.binary, fixture, path.join(output, "prepare"), "runtime", true);
  await sleep(2_500);
  const protocol = {
    schema: "vize.route-controls.v1",
    variants: images,
    tripletsPerWorkload: 81,
    totalTimedProcesses: 1458,
    orders,
    workloads,
    runnerScope:
      "prospectively pinned 16-vCPU owner controls; future full real-project 32-vCPU qualification remains required",
    actualCpu: {
      availableParallelism: os.availableParallelism(),
      reportedLogicalCpus: os.cpus().length,
      cpuModels: [...new Set(os.cpus().map((cpu) => cpu.model))],
      affinity: fs
        .readFileSync("/proc/self/status", "utf8")
        .split("\n")
        .filter((line) => line.startsWith("Cpus_allowed") || line.startsWith("Mems_allowed")),
      cgroupCpuMax: fs.existsSync("/sys/fs/cgroup/cpu.max")
        ? fs.readFileSync("/sys/fs/cgroup/cpu.max", "utf8")
        : null,
    },
    fixture,
    timestampPolicy: "prepare once; wait 2500ms; verify every byte; no repair",
    bootstrap: {
      pairedTriplets: true,
      median: true,
      draws: 10000,
      seed: "0x609a688",
      quantiles: [0.025, 0.975],
    },
    scope:
      "cold process/owner, unchanged same-path fixture; not disk-cold; cache destruction included; complete Debug packet parity; whole-libtest-process kernel VmHWM, not native/tree/PSS",
  };
  writeJson(path.join(output, "protocol.json"), protocol);
  const summaries: unknown[] = [];
  let detectedRegression = false;
  for (const [workloadIndex, workload] of workloads.entries()) {
    const directory = path.join(output, workload);
    fs.mkdirSync(directory);
    let expectedPacket: string | undefined;
    const raw: Array<{ triplet: number; order: readonly Slot[]; samples: Record<Slot, Packet> }> =
      [];
    for (let triplet = 0; triplet < 81; triplet += 1) {
      // Each group of three is a Latin rotation: 81 gives exactly 27 of
      // each slot in each phase, while alternate workloads reverse order.
      const order = orders[(triplet + (workloadIndex % 2) * 3) % orders.length]!;
      const samples: Partial<Record<Slot, Packet>> = {};
      for (const slot of order) {
        const variant = slot === "B" ? "candidate" : "base";
        const file = path.join(directory, String(triplet).padStart(3, "0") + "-" + slot + ".json");
        invoke(images[variant].binary, fixture, file, workload);
        const result = packet(file, workload);
        expectedPacket ??= result.packet;
        assert.equal(
          result.packet,
          expectedPacket,
          "full owner output must equal all A/A/B packets",
        );
        samples[slot] = result;
      }
      assert.ok(samples.A1 && samples.A2 && samples.B);
      raw.push({ triplet, order, samples: samples as Record<Slot, Packet> });
    }
    writeJson(path.join(directory, "all.json"), raw);
    const metrics = ["elapsedNs", "processHwmKiB"] as const;
    const analyses = metrics.map((metric) => {
      const deltas = raw.map(
        ({ samples }) =>
          Number(samples.B[metric]) - (Number(samples.A1[metric]) + Number(samples.A2[metric])) / 2,
      );
      const aa = raw.map(({ samples }) => Number(samples.A2[metric]) - Number(samples.A1[metric]));
      const calibrated = estimate(deltas);
      const control = estimate(aa);
      const repeatableIncrease = calibrated.low > 0;
      detectedRegression ||= repeatableIncrease;
      return {
        metric,
        calibrated,
        aa: control,
        positiveCandidateDeltas: deltas.filter((value) => value > 0).length,
        repeatableIncrease,
      };
    });
    summaries.push({ workload, fullPacketEqual: true, analyses });
  }
  for (const variant of ["base", "candidate"] as const)
    assert.equal(sha256(images[variant].binary), images[variant].sha256);
  writeJson(path.join(output, "summary.json"), {
    protocol,
    summaries,
    detectedRegression,
    noConfirmedRegression: !detectedRegression,
    performanceQualified: false,
    rootReviewRequired: true,
    realProjectStageAuthorized: false,
    acceptanceLimit:
      "No confirmed calibrated increase is only a diagnostic result and cannot clear any prior hold, qualify performance, enable auto-merge or authorize a real-project stage; real project wire/oracles/RSS/deadlines remain required. Any incomplete run is ineligible. No sample retries or selected reruns.",
  });
  assert.equal(
    detectedRegression,
    false,
    "repeatable cold/miss/time/RSS increase holds candidate and expensive real-project stage",
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode, variant] = process.argv.slice(2);
  if (mode === "freeze") {
    assert.ok(variant === "base" || variant === "candidate");
    freeze(variant);
  } else if (mode === "init-target") {
    assert.ok(variant === "base" || variant === "candidate");
    initializeTarget(variant);
  } else if (mode === "verify") {
    verifyCorrectness();
  } else {
    assert.equal(mode, "run");
    await run();
  }
}
