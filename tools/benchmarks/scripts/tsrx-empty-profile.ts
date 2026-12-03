import { fatalUtf8 } from "./tsrx-cli-schema.ts";
/** Independent exact-source public API qualification; no threshold-based acceptance. */
import assert from "node:assert/strict";
import { boundedCommand } from "./tsrx-observation/command.ts";
import { verifyObserverPlan } from "./tsrx-observation/plan.ts";
import { captureBuild } from "./tsrx-build-capture.ts";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import { platform, release } from "node:os";
import { allocationProfiles } from "./tsrx-allocation-profile.ts";

const root = process.cwd(),
  evidence = join(root, "tsrx-empty-evidence");
assert.ok(!existsSync(evidence));
mkdirSync(evidence);
const observerPlan = verifyObserverPlan(root);
const baseSha = process.env.BASE_SHA!,
  headSha = process.env.HEAD_SHA!;
const driver = join(root, "tools/benchmarks/scripts/tsrx-empty-profile.rs");
const profile = process.env.BENCH_PROFILE;
assert.ok(profile === "ci-opt" || profile === "release");
const description =
  profile === "ci-opt"
    ? "ci-opt (opt-level=3, thin LTO, 16 codegen units)"
    : "shipped release (opt-level=3, fat LTO, one codegen unit)";
const run = (command: string, args: string[], cwd = root): string =>
  boundedCommand(command, args, cwd, evidence).trim();
const sha256 = (file: string): string =>
  createHash("sha256").update(readFileSync(file)).digest("hex");
const write = (name: string, value: unknown): void =>
  writeFileSync(join(evidence, name), JSON.stringify(value, null, 2) + "\n");
const median = (values: number[]): number =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
const json = (text: string): unknown => JSON.parse(text);
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const numberField = (value: Record<string, unknown>, name: string): number => {
  const field = value[name];
  assert.ok(typeof field === "number" && Number.isFinite(field), name);
  return field;
};
type Role = "base" | "head";
const roles: Role[] = ["base", "head"],
  binaries = {} as Record<Role, string>;
for (const label of roles) {
  const source = join(root, label),
    expected = label === "base" ? baseSha : headSha;
  assert.equal(run("git", ["rev-parse", "HEAD"], source), expected);
  const example = join(source, "davinci/vize_l4/examples/tsrx_empty_profile.rs");
  mkdirSync(join(source, "davinci/vize_l4/examples"), { recursive: true });
  copyFileSync(driver, example);
  const env: NodeJS.ProcessEnv = { ...process.env, CARGO_TARGET_DIR: join(root, "targets", label) };
  const stdoutPath = join(evidence, `build-${label}.jsonl`),
    stderrPath = join(evidence, `build-${label}.stderr`);
  const built = join(root, "targets", label, profile, "examples/tsrx_empty_profile");
  const binary = join(evidence, `profile-${label}`);
  captureBuild(
    "cargo",
    [
      "build",
      "--locked",
      "-p",
      "vize_l4",
      "--profile",
      profile,
      "--features",
      "typescript",
      "--example",
      "tsrx_empty_profile",
      "--message-format=json",
    ],
    {
      cwd: source,
      env,
      stdout: stdoutPath,
      stderr: stderrPath,
      outcome: join(evidence, `build-${label}-outcome.json`),
      executable: built,
      binary,
      timeoutMs: 15 * 60_000,
    },
  );
  fatalUtf8(readFileSync(stderrPath));
  const records = fatalUtf8(readFileSync(stdoutPath)).split("\n").filter(Boolean).map(json);
  const executable = records.flatMap((value) =>
    record(value) &&
    value.reason === "compiler-artifact" &&
    typeof value.executable === "string" &&
    record(value.target) &&
    value.target.name === "tsrx_empty_profile"
      ? [value.executable]
      : [],
  );
  assert.equal(executable.length, 1);
  assert.equal(executable[0], built);
  binaries[label] = binary;
}
// Flush both copied images before resident/dirty memory samples.
boundedCommand("sync", [], root, evidence, 60_000);
const corpus = join(root, "base/tests/_fixtures/tsrx/mount");
const inputs = readdirSync(corpus)
  .filter((file) => file.endsWith(".tsrx"))
  .sort()
  .map((name) => ({
    name,
    sha256: sha256(join(corpus, name)),
    bytes: statSync(join(corpus, name)).size,
  }));
assert.equal(inputs.length, 18);
write("inputs.json", inputs);
const packets = {} as Record<Role, unknown>;
for (const label of roles) {
  packets[label] = json(run(binaries[label], ["packet", corpus, "all"]));
  write(`packet-${label}.json`, packets[label]);
}
assert.deepEqual(packets.head, packets.base, "existing complete output packets changed");
const control = join(corpus, "../syntax-empty-container.tsrx"),
  source = readFileSync(control, "utf8");
assert.equal(source.split("A()").length - 1, 1);
const unusedSource = source.replace("A()", "A(props)");
writeFileSync(join(evidence, "control-unused-props.tsrx"), unusedSource);
write("control-inputs.json", [
  { name: relative(root, control), sha256: sha256(control) },
  {
    name: "control-unused-props.tsrx",
    source_origin: relative(root, control),
    source_origin_sha256: sha256(control),
    edit: "replace the single A() with A(props)",
    sha256: sha256(join(evidence, "control-unused-props.tsrx")),
  },
]);
for (const lane of ["no-props", "unused-props"]) {
  const observed = {} as Record<Role, unknown>;
  for (const label of roles) {
    observed[label] = json(run(binaries[label], ["packet", corpus, lane]));
    write(`packet-${lane}-${label}.json`, observed[label]);
  }
  assert.deepEqual(observed.head, observed.base, `${lane} complete output changed`);
}
const affinity = /^Cpus_allowed_list:\s*(.+)$/mu
  .exec(readFileSync("/proc/self/status", "utf8"))?.[1]
  ?.trim();
assert.ok(affinity);
const cpu = Number(affinity.split(/[,-]/u)[0]);
assert.ok(Number.isSafeInteger(cpu));
type Measurement = {
  elapsed_ns: number;
  emitted_bytes: number;
  resident_rss_kib: number;
  anonymous_kib: number;
  private_dirty_kib: number;
  maxrss_kib: number;
  iterations: number;
  modules: number;
};
function measurement(text: string): Omit<Measurement, "maxrss_kib"> {
  const value = json(text);
  assert.ok(record(value));
  return {
    ...value,
    elapsed_ns: numberField(value, "elapsed_ns"),
    emitted_bytes: numberField(value, "emitted_bytes"),
    resident_rss_kib: numberField(value, "resident_rss_kib"),
    anonymous_kib: numberField(value, "anonymous_kib"),
    private_dirty_kib: numberField(value, "private_dirty_kib"),
    iterations: numberField(value, "iterations"),
    modules: numberField(value, "modules"),
  };
}
type WallPair = Record<Role, Measurement> & { order: Role[]; ratio: number };
type WallLane = {
  pairs: WallPair[];
  median_paired_ratio: number;
  base_median_ns: number;
  head_median_ns: number;
};
const lanes: Record<string, WallLane> = {};
const nativeWorkloads: [string, number][] = [
  ["all", 10000],
  ["empty", 200000],
  ["no-props", 500000],
  ["unused-props", 500000],
  ["all-aa", 10000],
  ["empty-aa", 200000],
  ["no-props-aa", 500000],
  ["unused-props-aa", 500000],
];
for (const [lane, iterations] of nativeWorkloads) {
  const pairs: WallPair[] = [];
  for (let pair = 0; pair < 9; pair++) {
    const observed = {} as Record<Role, Measurement>,
      order: Role[] = pair % 2 ? ["head", "base"] : ["base", "head"];
    for (const label of order) {
      const rss = join(evidence, `rss-${lane}-${pair}-${label}.txt`);
      const result = measurement(
        run("/usr/bin/time", [
          "-f",
          "%M",
          "-o",
          rss,
          "taskset",
          "-c",
          String(cpu),
          binaries[lane.endsWith("-aa") ? "base" : label],
          "measure",
          corpus,
          lane.replace(/-aa$/u, ""),
          String(iterations),
        ]),
      );
      observed[label] = { ...result, maxrss_kib: Number(readFileSync(rss, "utf8").trim()) };
    }
    assert.equal(observed.base.emitted_bytes, observed.head.emitted_bytes);
    pairs.push({ order, ...observed, ratio: observed.head.elapsed_ns / observed.base.elapsed_ns });
  }
  lanes[lane] = {
    pairs,
    median_paired_ratio: median(pairs.map((pair) => pair.ratio)),
    base_median_ns: median(pairs.map((pair) => pair.base.elapsed_ns)),
    head_median_ns: median(pairs.map((pair) => pair.head.elapsed_ns)),
  };
}
type InstructionPair = Record<Role, number> & { order: Role[]; ratio: number };
type InstructionLane = {
  pairs: InstructionPair[];
  base: number;
  head: number;
  median_paired_ratio: number;
};
const instructions: Record<string, InstructionLane> = {};
const countedWorkloads: [string, number][] = [
  ["all", 500],
  ["empty", 5000],
  ["no-props", 5000],
  ["unused-props", 5000],
  ["all-aa", 500],
  ["empty-aa", 5000],
  ["no-props-aa", 5000],
  ["unused-props-aa", 5000],
];
for (const [lane, iterations] of countedWorkloads) {
  const pairs: InstructionPair[] = [];
  for (let pair = 0; pair < 3; pair++) {
    const observed = {} as Record<Role, number>,
      order: Role[] = pair % 2 ? ["head", "base"] : ["base", "head"];
    for (const label of order) {
      const counts = join(evidence, `callgrind-${lane}-${pair}-${label}.out`);
      run("valgrind", [
        "--tool=callgrind",
        "--quiet",
        `--callgrind-out-file=${counts}`,
        binaries[lane.endsWith("-aa") ? "base" : label],
        "measure",
        corpus,
        lane.replace(/-aa$/u, ""),
        String(iterations),
      ]);
      const totals = readFileSync(counts, "utf8")
        .split("\n")
        .filter((line) => line.startsWith("summary:"))
        .map((line) => Number(line.split(/\s+/u)[1]));
      assert.equal(totals.length, 1);
      observed[label] = totals[0]!;
    }
    pairs.push({ order, ...observed, ratio: observed.head / observed.base });
  }
  instructions[lane] = {
    pairs,
    base: median(pairs.map((pair) => pair.base)),
    head: median(pairs.map((pair) => pair.head)),
    median_paired_ratio: median(pairs.map((pair) => pair.ratio)),
  };
}
const allocations = allocationProfiles(root, evidence, profile);
const report = {
  observerPlan,
  base_sha: baseSha,
  head_sha: headSha,
  driver_sha: process.env.DRIVER_SHA,
  driver_rs_sha256: sha256(driver),
  driver_ts_sha256: sha256(new URL(import.meta.url).pathname),
  profile: description,
  platform: `${platform()} ${release()}`,
  rustc: run("rustc", ["--version"]),
  binaries: Object.fromEntries(roles.map((label) => [label, sha256(binaries[label])])),
  same_existing_output_packets: true,
  corpus_module_count: inputs.length,
  lanes,
  whole_process_instructions: instructions,
  valgrind: run("valgrind", ["--version"]),
  measurement_cpu: cpu,
  allocation_counts: {
    path: "allocation-report.json",
    sha256: sha256(join(evidence, "allocation-report.json")),
    increases: allocations.increases,
  },
};
write("report.json", report);
const summary = [
  `Base: ${baseSha}; head: ${headSha}; driver: ${report.driver_sha}.`,
  "",
  description,
  "",
  "Existing outputs: 18/18 complete packets byte-identical.",
  "",
  "| Workload | Base median (ms) | Head median (ms) | Median paired H/B |",
  "| --- | ---: | ---: | ---: |",
];
for (const [lane, value] of Object.entries(lanes))
  summary.push(
    `| ${lane} | ${(value.base_median_ns / 1e6).toFixed(3)} | ${(value.head_median_ns / 1e6).toFixed(3)} | ${value.median_paired_ratio.toFixed(6)} |`,
  );
summary.push(
  "",
  "Nine alternating process pairs per workload; 100 warmup iterations per process.",
  "The all lane repeats 18 existing TSRX modules 10,000 times; empty repeats the existing @empty module 200,000 times.",
  "The no-props lane repeats source-pinned syntax-empty-container.tsrx 500,000 times.",
  "The unused-props lane applies the recorded single A() to A(props) edit to that same fixture, guarding an empty admitted analysis.",
  "Every -aa lane compares the baseline executable against itself on the corresponding workload.",
  "Native resident and dirty memory are read from smaps_rollup after timing; maxrss is retained.",
  "Newly admitted inputs have no successful baseline output and are qualified by exact mounted parity separately.",
  "",
  "Whole-process Callgrind instructions (three alternating pairs; startup/warmup/IO included):",
);
for (const [lane, value] of Object.entries(instructions))
  summary.push(
    `- ${lane}: ${value.base} -> ${value.head}; H/B ${value.median_paired_ratio.toFixed(9)}`,
  );
writeFileSync(join(evidence, "summary.md"), summary.join("\n") + "\n");
console.log(summary.join("\n"));
