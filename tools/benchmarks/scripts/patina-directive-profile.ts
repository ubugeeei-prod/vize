import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  cargoArtifacts, checked, checkoutClean, copyExecutable, executableArtifact,
  firstAllowedCpu, median, number, object, pairedRatios, positiveNumber,
  readJson, readText, requiredEnv, run, sha256, string, writeJson,
} from "./patina-profile-support.ts";
import type { BuildReceipt, JsonValue } from "./patina-profile-support.ts";

type Role = "base" | "head" | "base-twin" | "head-twin";
interface DirectiveReport {
  bench_id: string;
  allocs: number;
  fixture: JsonValue;
  harness_version: JsonValue;
  wall_ns: { p50: number };
  alloc_bytes_peak: number;
}
interface ProcessReceipt { role: Role; pair: number; argv: string[]; returncode: number | null }
interface Summary {
  bench: string;
  baseAAWallRatio: number;
  headAAWallRatio: number;
  twinPairedWallRatio: number;
  combinedPairedWallRatio: number;
  baseAllocs: number[];
  headAllocs: number[];
  unchangedCeiling: number;
  baseWallNs: number[];
  headWallNs: number[];
  pairedWallRatio: number;
  basePeakAllocBytes: number[];
  headPeakAllocBytes: number[];
}

function directiveReport(path: string): DirectiveReport {
  const value = object(readJson(path));
  const fixture = value.fixture;
  const harnessVersion = value.harness_version;
  assert(fixture !== undefined && harnessVersion !== undefined, "missing benchmark fixture/harness identity");
  return {
    bench_id: string(value.bench_id), allocs: number(value.allocs), fixture,
    harness_version: harnessVersion, wall_ns: { p50: positiveNumber(object(value.wall_ns).p50) },
    alloc_bytes_peak: number(value.alloc_bytes_peak),
  };
}

const root = requiredEnv("GITHUB_WORKSPACE");
const out = join(root, "patina-directive-performance");
mkdirSync(out);
const source = join(root, "measurement-source");
checked(["git", "clone", "--no-hardlinks", join(root, "head"), source]);
assert.equal(process.platform, "linux", "directive CPU affinity requires Linux /proc/self/status");
const receipt = {
  driver: requiredEnv("GITHUB_SHA"),
  roles: {} as Partial<Record<Role, BuildReceipt>>,
  processes: [] as ProcessReceipt[],
  rustc: checked(["rustc", "-Vv"]),
  cpu: checked(["lscpu"]),
  affinityCpu: firstAllowedCpu(readText("/proc/self/status")),
  sourceDateEpoch: checked(["git", "show", "-s", "--format=%ct", "HEAD"], { cwd: join(root, "base") }).trim(),
};
const target = join(requiredEnv("RUNNER_TEMP"), "patina-directive-target");
const roles: Role[] = ["base", "head", "base-twin", "head-twin"];
for (const role of roles) {
  const logical = role.replace(/-twin$/, "");
  const revision = checked(["git", "rev-parse", "HEAD"], { cwd: join(root, logical) }).trim();
  checkoutClean(source, revision);
  const argv = ["cargo", "bench", "--locked", "-p", "vize_patina", "--bench", "davinci_markup", "--no-run", "--message-format=json-render-diagnostics"];
  console.log("Building", role, revision);
  const child = run(argv, { cwd: source, env: { ...process.env, CARGO_TARGET_DIR: target, SOURCE_DATE_EPOCH: receipt.sourceDateEpoch } });
  writeFileSync(join(out, `${role}-build.stderr.txt`), child.stderr);
  writeFileSync(join(out, `${role}-build.stdout.jsonl`), child.stdout);
  assert.equal(child.status, 0, child.stderr.slice(-10000));
  const artifact = executableArtifact(cargoArtifacts(child.stdout), "davinci_markup");
  const retained = join(requiredEnv("RUNNER_TEMP"), `${role}-directive-bench`);
  copyExecutable(artifact.executable, retained);
  receipt.roles[role] = { revision, binary: retained, sha256: sha256(readFileSync(retained)), argv, features: artifact.features, profile: artifact.profile };
  writeJson(join(out, "receipt.json"), receipt, true);
  rmSync(target, { recursive: true });
}
for (const role of ["base", "head"] as const) {
  const original = receipt.roles[role];
  const twin = receipt.roles[`${role}-twin`];
  assert(original && twin);
  assert.equal(original.sha256, twin.sha256, JSON.stringify([role, "independent clean-build twin changed executable bytes"]));
}
const reports: Record<Role, Record<string, DirectiveReport[]>> = { base: {}, head: {}, "base-twin": {}, "head-twin": {} };
const ids = ["patina_jsx_markup_one_root", "patina_s2_markup_one_root"];
for (let pair = 0; pair < 6; pair++) {
  for (const role of pair % 2 === 0 ? roles : [...roles].reverse()) {
    const build = receipt.roles[role];
    assert(build);
    const argv = ["taskset", "-c", String(receipt.affinityCpu), build.binary, "--bench", "--measurement-time", "0.2", "--warm-up-time", "0.2"];
    const child = run(argv, { cwd: source });
    writeFileSync(join(out, `${role}-${pair}.stdout.txt`), child.stdout);
    writeFileSync(join(out, `${role}-${pair}.stderr.txt`), child.stderr);
    receipt.processes.push({ role, pair, argv, returncode: child.status });
    writeJson(join(out, "receipt.json"), receipt, true);
    assert.equal(child.status, 0, child.stdout.slice(-5000) + child.stderr.slice(-5000));
    for (const bench of ids) {
      const report = join(source, "tools/benchmarks/results/davinci", `${bench}.json`);
      assert(existsSync(report) && statSync(report).isFile(), report);
      const data = directiveReport(report);
      assert.equal(data.bench_id, bench);
      (reports[role][bench] ??= []).push(data);
      writeFileSync(join(out, `${role}-${pair}-${bench}.json`), readFileSync(report));
      unlinkSync(report);
    }
  }
}
const summary: Summary[] = [];
for (const [bench, baselineAllocs, ceiling] of [
  ["patina_jsx_markup_one_root", 1, 0],
  ["patina_s2_markup_one_root", 8, 7],
] as const) {
  const base = reports.base[bench];
  const head = reports.head[bench];
  const baseTwin = reports["base-twin"][bench];
  const headTwin = reports["head-twin"][bench];
  assert(base && head && baseTwin && headTwin);
  for (const samples of [base, head, baseTwin, headTwin]) assert.equal(samples.length, 6, "paired process count drift");
  assert([...base, ...baseTwin].every((sample) => sample.allocs === baselineAllocs), JSON.stringify([bench, "baseline reproduction", [...base, ...baseTwin]]));
  assert([...head, ...headTwin].every((sample) => sample.allocs === ceiling), JSON.stringify([bench, "unchanged allocation ceiling", [...head, ...headTwin]]));
  const first = base[0];
  assert(first);
  for (const sample of [...base, ...head]) {
    assert.deepEqual(sample.fixture, first.fixture);
    assert.deepEqual(sample.harness_version, first.harness_version);
  }
  const wall = (samples: DirectiveReport[]): number[] => samples.map((sample) => sample.wall_ns.p50);
  const a = wall(base), b = wall(head), ta = wall(baseTwin), tb = wall(headTwin);
  const combinedBase = a.map((value, index) => { const twin = ta[index]; assert(twin !== undefined); return value + twin; });
  const combinedHead = b.map((value, index) => { const twin = tb[index]; assert(twin !== undefined); return value + twin; });
  summary.push({
    bench,
    baseAAWallRatio: median(pairedRatios(a, ta)), headAAWallRatio: median(pairedRatios(b, tb)),
    twinPairedWallRatio: median(pairedRatios(ta, tb)), combinedPairedWallRatio: median(pairedRatios(combinedBase, combinedHead)),
    baseAllocs: base.map((sample) => sample.allocs), headAllocs: head.map((sample) => sample.allocs), unchangedCeiling: ceiling,
    baseWallNs: a, headWallNs: b, pairedWallRatio: median(pairedRatios(a, b)),
    basePeakAllocBytes: base.map((sample) => sample.alloc_bytes_peak), headPeakAllocBytes: head.map((sample) => sample.alloc_bytes_peak),
  });
}
writeJson(join(out, "receipt.json"), receipt, true);
writeJson(join(out, "summary.json"), summary, true);
console.log(JSON.stringify(summary, null, 2));
