// Source-bound owner admission controls. Raw process packets are never discarded.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
  assertCleanRepository,
  revision,
  sha256,
  writeJson,
} from "./real-project-observation-rss.ts";

const variants = {
  base: "bdc545dd554a861e347f774ca4967e997b625c8f",
  candidate: "3c89522932170ce76223586d4e1b6065e91c3581",
} as const;
const probe = "crates/vize_canon/src/corsa_bridge/vue_dependencies_alias/context/routes/profile.rs";
const probeSha256 = "41e48c0877472164cf28da73f98c90b3ebada16924670e4e96640ba26daddb0e";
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
type Variant = keyof typeof variants;
type Slot = "A1" | "A2" | "B";
const orders: readonly (readonly Slot[])[] = [
  ["A1", "A2", "B"],
  ["A2", "B", "A1"],
  ["B", "A1", "A2"],
  ["B", "A2", "A1"],
  ["A2", "A1", "B"],
  ["A1", "B", "A2"],
];
interface Frozen {
  variant: Variant;
  source: string;
  binary: string;
  sha256: string;
  probeSha256: string;
}
interface Packet {
  schema: "vize.route-discovery-profile.v1";
  workload: string;
  elapsedNs: string;
  processHwmKiB: number;
  packet: string;
  scope: string;
}
function required(name: string): string {
  const value = process.env[name];
  assert.ok(value, name);
  return path.resolve(value);
}
function object(value: unknown): Record<string, unknown> {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}
function packet(file: string, workload: string): Packet {
  const row = object(JSON.parse(fs.readFileSync(file, "utf8")) as unknown);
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
function frozen(file: string, variant: Variant): Frozen {
  const row = object(JSON.parse(fs.readFileSync(file, "utf8")) as unknown);
  assert.equal(row.variant, variant);
  assert.equal(row.source, variants[variant]);
  assert.equal(row.probeSha256, probeSha256);
  assert.ok(typeof row.binary === "string" && path.isAbsolute(row.binary));
  assert.equal(row.sha256, sha256(row.binary));
  return row as unknown as Frozen;
}
function freeze(variant: Variant): void {
  const repository = required("VIZE_ROUTE_SOURCE");
  assertCleanRepository(repository);
  assert.equal(revision(repository), variants[variant]);
  assert.equal(sha256(path.join(repository, probe)), probeSha256);
  const messages = fs
    .readFileSync(required("VIZE_ROUTE_BUILD_MESSAGES"), "utf8")
    .trim()
    .split("\n");
  const executables: string[] = [];
  for (const line of messages) {
    const value = object(JSON.parse(line) as unknown);
    if (value.reason !== "compiler-artifact" || typeof value.executable !== "string") continue;
    const target = object(value.target);
    const profile = object(value.profile);
    if (target.name === "vize_canon" && profile.test === true) executables.push(value.executable);
  }
  assert.equal(executables.length, 1, "one actual vize_canon libtest artifact required");
  const original = executables[0];
  assert.ok(original !== undefined && path.isAbsolute(original));
  const destination = path.join(required("VIZE_ROUTE_FROZEN"), variant);
  fs.mkdirSync(destination, { recursive: true });
  const binary = path.join(destination, "route-profile");
  fs.copyFileSync(original, binary, fs.constants.COPYFILE_EXCL);
  fs.chmodSync(binary, 0o755);
  assert.equal(sha256(original), sha256(binary));
  writeJson(path.join(destination, "receipt.json"), {
    variant,
    source: variants[variant],
    binary,
    sha256: sha256(binary),
    probeSha256,
    original,
    mode: "0755",
    compilation:
      "cargo test --locked --profile ci -p vize_canon --lib --no-run --message-format=json",
  });
}
function invoke(
  binary: string,
  fixture: string,
  output: string,
  workload: string,
  prepareOnly = false,
): void {
  const result = spawnSync(
    binary,
    [profileTest, "--exact", "--ignored", "--nocapture", "--test-threads=1"],
    {
      env: {
        ...process.env,
        VIZE_ROUTE_PROFILE_FIXTURE: fixture,
        VIZE_ROUTE_PROFILE_OUTPUT: output,
        VIZE_ROUTE_PROFILE_WORKLOAD: workload,
        VIZE_ROUTE_PROFILE_PREPARE_ONLY: prepareOnly ? "1" : "0",
      },
      encoding: "utf8",
      timeout: 60_000,
      maxBuffer: 4 * 1024 * 1024,
    },
  );
  fs.writeFileSync(output + ".stdout", result.stdout ?? "", { flag: "wx" });
  fs.writeFileSync(output + ".stderr", result.stderr ?? "", { flag: "wx" });
  writeJson(output + ".process.json", {
    status: result.status,
    signal: result.signal,
    error: result.error?.message ?? null,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0, result.stderr);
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
    const result = spawnSync(image.binary, [name, "--exact", "--nocapture", "--test-threads=1"], {
      encoding: "utf8",
      timeout: 60_000,
      maxBuffer: 4 * 1024 * 1024,
    });
    fs.writeFileSync(path.join(output, String(index) + ".stdout"), result.stdout ?? "", {
      flag: "wx",
    });
    fs.writeFileSync(path.join(output, String(index) + ".stderr"), result.stderr ?? "", {
      flag: "wx",
    });
    const row = {
      name,
      status: result.status,
      signal: result.signal,
      error: result.error?.message ?? null,
    };
    results.push(row);
    writeJson(path.join(output, String(index) + ".json"), row);
    assert.equal(result.error, undefined);
    assert.equal(result.signal, null);
    assert.equal(result.status, 0, result.stderr);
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
    realProjectEligible: !detectedRegression,
    acceptanceLimit:
      "No detected calibrated increase is a control-stage eligibility result, not proof of universal non-regression; real project wire/oracles/RSS/deadlines remain required. Any incomplete run is ineligible. No sample retries or selected reruns.",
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
  } else if (mode === "verify") {
    verifyCorrectness();
  } else {
    assert.equal(mode, "run");
    await run();
  }
}
