import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import {
  array, cargoArtifacts, copyExecutable, executableArtifact,
  firstAllowedCpu, median, number, object, pairedRatios, positiveNumber,
  readJson, readText, requiredEnv, sha256, string, writeJson,
} from "./patina-profile-support.ts";
import type { BuildReceipt, JsonValue } from "./patina-profile-support.ts";
import { assertFreshTarget, captureProcessOutputs, retainedCommand } from "./patina-command.ts";
import type { CapturedOutput, CommandEvidence } from "./patina-command.ts";
import { directiveInstructions } from "./patina-directive-instructions.ts";
import { directiveArtifacts } from "./patina-directive-artifacts.ts";
import type { DirectiveArtifactEvidence } from "./patina-directive-artifacts.ts";

const BASE = "609a688ae09c01a52a3c2ffa22c2acef742691d1";
const HEAD = "16a3bd8173edcadf3d5ee1dafc941ee6b8b86b45";
const PRODUCT_PATH = "crates/vize_patina/src/markup/batch.rs";

type Role = "base" | "head" | "base-twin" | "head-twin";
interface DirectiveBuildReceipt extends BuildReceipt { normalArtifacts: DirectiveArtifactEvidence }
interface DirectiveReport {
  bench_id: string;
  allocs: number;
  fixture: JsonValue;
  harness_version: JsonValue;
  wall_ns: { p50: number; p95: number };
  alloc_bytes_peak: number;
  rss_peak_bytes: number;
}
interface ProcessReceipt { role: Role; pair: number; argv: string[]; returncode: number | null; outputs: CapturedOutput[] }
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
  baseRssBytes: number[];
  headRssBytes: number[];
  baseTwinRssBytes: number[];
  headTwinRssBytes: number[];
}

function directiveReport(path: string): DirectiveReport {
  const value = object(readJson(path));
  const fixture = value.fixture;
  const harnessVersion = value.harness_version;
  assert(fixture !== undefined && harnessVersion !== undefined, "missing benchmark fixture/harness identity");
  return {
    bench_id: string(value.bench_id), allocs: number(value.allocs), fixture,
    harness_version: harnessVersion, wall_ns: { p50: positiveNumber(object(value.wall_ns).p50), p95: positiveNumber(object(value.wall_ns).p95) },
    alloc_bytes_peak: number(value.alloc_bytes_peak),
    rss_peak_bytes: number(value.rss_peak_bytes),
  };
}

function originalCriterionSamples(directory: string, bench: string, report: DirectiveReport): { iterations: number[]; timesNs: number[]; perIterationNs: number[]; sampleSha256: string } {
  const path = join(directory, bench, "run/new/sample.json");
  const identity = object(readJson(join(directory, bench, "run/new/benchmark.json")));
  assert.equal(identity.group_id, bench); assert.equal(identity.function_id, "run");
  assert.equal(identity.full_id, `${bench}/run`);
  const raw = object(readJson(path));
  const iterations = array(raw.iters).map(positiveNumber), timesNs = array(raw.times).map(positiveNumber);
  assert.equal(iterations.length, 60); assert.equal(timesNs.length, 60);
  assert(iterations.every(Number.isSafeInteger), "Criterion iteration counts must be exact positive integers");
  const perIterationNs = timesNs.map((time, index) => { const count = iterations[index]; assert(count !== undefined); return time / count; });
  const sorted = [...perIterationNs].sort((a, b) => a - b);
  const percentile = (q: number): number => {
    const value = sorted[Math.max(1, Math.ceil(q * sorted.length)) - 1]; assert(value !== undefined);
    return Math.round(value);
  };
  assert.equal(report.wall_ns.p50, percentile(0.50), "original raw Criterion samples disagree with Davinci p50");
  assert.equal(report.wall_ns.p95, percentile(0.95), "original raw Criterion samples disagree with Davinci p95");
  return { iterations, timesNs, perIterationNs, sampleSha256: sha256(readFileSync(path)) };
}

const root = requiredEnv("GITHUB_WORKSPACE");
const out = join(root, "patina-directive-performance");
const phase = process.argv.includes("--preflight-only") ? "preflight" : "measurement";
const jobStartedSeconds = Number(requiredEnv("VIZE_QUALIFICATION_STARTED_SECONDS"));
assert(Number.isSafeInteger(jobStartedSeconds) && jobStartedSeconds > 0);
const deadlineAtMs = jobStartedSeconds * 1000 + 64 * 60 * 1000;
mkdirSync(out, { recursive: true });
const receipt = {
  driver: requiredEnv("GITHUB_SHA"),
  base: BASE, head: HEAD,
  commands: [] as CommandEvidence[],
  source: {} as Record<string, unknown>,
  roles: {} as Partial<Record<Role, DirectiveBuildReceipt>>,
  processes: [] as ProcessReceipt[],
  rustc: "", cpu: "", affinityCpu: -1,
  profile: "release; workspace fat LTO / one codegen unit; uninstrumented normal timing",
  performanceVerdict: "PENDING: wall, RSS and optimized-copy-elision require independent review of all samples, A/A controls and actual assembly; a green job alone is not acceptance",
  rssMethod: "original harness process-wide peak growth; S2 executes after JSX in each process, so these are process-scoped diagnostics rather than independent per-case peaks",
  buildEnvironment: { rustflags: process.env.RUSTFLAGS ?? null, encodedRustflags: process.env.CARGO_ENCODED_RUSTFLAGS ?? null, rustcWrapper: process.env.RUSTC_WRAPPER ?? null },
  sourceDateEpoch: "",
  budget: { jobStartedSeconds, deadlineAtMs, workMinutes: 64, originalJobMinutes: 75, reservedCleanupAndArtifactMinutes: 11 },
};
const save = (): void => writeJson(join(out, phase === "preflight" ? "preflight-receipt.json" : "receipt.json"), receipt, true);
const recordCommand = (row: CommandEvidence): void => { receipt.commands.push(row); save(); };
function command(label: string, argv: string[], cwd: string, env = process.env, capture?: (record: CommandEvidence) => void): { stdout: string; stderr: string; status: number | null } {
  return retainedCommand(out, label, argv, { cwd, env, deadlineAtMs }, recordCommand, capture);
}
let metadataCommand = 0;
function checked(argv: readonly string[], options: { cwd?: string } = {}): string {
  const child = command(`${phase}-metadata-${metadataCommand++}`, [...argv], options.cwd ?? process.cwd());
  assert.equal(child.status, 0, child.stdout.slice(-8000) + child.stderr.slice(-8000));
  return child.stdout;
}
function checkoutClean(source: string, revision: string): void {
  checked(["git", "checkout", "--detach", "--force", revision], { cwd: source });
  checked(["git", "clean", "-ffd"], { cwd: source });
  assert.equal(checked(["git", "status", "--porcelain"], { cwd: source }), "");
}
receipt.sourceDateEpoch = checked(["git", "show", "-s", "--format=%ct", "HEAD"], { cwd: join(root, "base") }).trim();
function git(args: string[]): string { return checked(["git", ...args], { cwd: join(root, "head") }); }
assert.equal(git(["rev-parse", "HEAD"]).trim(), HEAD);
assert.equal(checked(["git", "rev-parse", "HEAD"], { cwd: join(root, "base") }).trim(), BASE);
git(["merge-base", "--is-ancestor", BASE, HEAD]);
const changed = git(["diff", "--no-renames", "--name-only", BASE, HEAD]).trim().split("\n");
assert.deepEqual(changed, [PRODUCT_PATH]);
const baselineSource = git(["show", `${BASE}:${PRODUCT_PATH}`]);
const candidateSource = git(["show", `${HEAD}:${PRODUCT_PATH}`]);
const expectedSource = baselineSource
  .replace("directives: SmallVec<[&'r RankedMarkupRule<'r>; 8]>", "directives: SmallVec<[&'r RankedMarkupRule<'r>; 16]>")
  .replace("    pub fn new(rules: &'r [RankedMarkupRule<'r>]) -> Self {", "    #[inline]\n    pub fn new(rules: &'r [RankedMarkupRule<'r>]) -> Self {");
assert.notEqual(expectedSource, baselineSource);
assert.equal(candidateSource, expectedSource, "candidate escaped the reviewed capacity/inline delta");
const entries = (revision: string): { path: string; blob: string }[] => git(["ls-tree", "-r", "-z", revision]).split("\0").filter(Boolean).map((entry) => {
  const split = entry.indexOf("\t"); assert(split > 0);
  const blob = entry.slice(0, split).split(" ")[2]; assert(blob);
  return { path: entry.slice(split + 1), blob };
});
const isLock = (path: string): boolean => /^(Cargo\.lock|pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|npm-shrinkwrap\.json)$/.test(basename(path));
const a = entries(BASE), b = entries(HEAD);
const locks = b.filter((entry) => isLock(entry.path)), manifests = b.filter((entry) => basename(entry.path) === "Cargo.toml");
assert.equal(locks.length, 48); assert.equal(manifests.length, 77);
assert.deepEqual(a.filter((entry) => isLock(entry.path)), locks);
assert.deepEqual(a.filter((entry) => basename(entry.path) === "Cargo.toml"), manifests);
const commonPaths = ["Cargo.toml", "Cargo.lock", ".cargo/config.toml", "crates/vize_patina/benches/davinci_markup.rs", "tools/benchmarks/crates/davinci_harness/src/stage.rs", "tools/benchmarks/crates/davinci_harness/src/lib.rs", "tools/benchmarks/crates/davinci_harness/src/instruction.rs", "tools/benchmarks/scripts/instruction-counts-lib.mjs"];
const common = commonPaths.map((path) => {
  const before = git(["show", `${BASE}:${path}`]), after = git(["show", `${HEAD}:${path}`]);
  assert.equal(before, after, `measurement source changed: ${path}`);
  return { path, sha256: sha256(after) };
});
const manifest = git(["show", `${HEAD}:Cargo.toml`]);
assert.match(manifest, /\[profile\.release\][\s\S]*?lto = "fat"\ncodegen-units = 1/);
assert.doesNotMatch(manifest, /\[profile\.bench\]/);
assert.deepEqual(Object.keys(process.env).filter((key) => /^CARGO_PROFILE_(RELEASE|BENCH)_/.test(key)), [], "environment profile overrides would escape the shipping profile");
assert.match(git(["show", `${HEAD}:tools/benchmarks/crates/davinci_harness/src/lib.rs`]), /SAMPLE_SIZE: usize = 60/);
receipt.source = { baseTree: git(["rev-parse", `${BASE}^{tree}`]).trim(), headTree: git(["rev-parse", `${HEAD}^{tree}`]).trim(), changed, common, locks, manifests };
writeFileSync(join(out, "product.patch"), git(["diff", "--no-renames", BASE, HEAD]));
save();
if (phase === "preflight") process.exit(0);
assert.equal(process.platform, "linux", "directive CPU affinity requires Linux /proc/self/status");
receipt.rustc = checked(["rustc", "-Vv"]);
receipt.cpu = checked(["lscpu"]);
receipt.affinityCpu = firstAllowedCpu(readText("/proc/self/status"));
const source = join(root, "measurement-source");
checked(["git", "clone", "--no-hardlinks", join(root, "head"), source]);
const target = join(requiredEnv("RUNNER_TEMP"), "patina-directive-target");
assertFreshTarget(target);
const roles: Role[] = ["base", "head", "base-twin", "head-twin"];
for (const role of roles) {
  const logical = role.replace(/-twin$/, "");
  const revision = checked(["git", "rev-parse", "HEAD"], { cwd: join(root, logical) }).trim();
  checkoutClean(source, revision);
  const argv = ["cargo", "bench", "--locked", "-p", "vize_patina", "--bench", "davinci_markup", "--no-run", "--message-format=json-render-diagnostics"];
  console.log("Building", role, revision);
  assertFreshTarget(target);
  const child = command(`${role}-build`, argv, source, { ...process.env, CARGO_TARGET_DIR: target, SOURCE_DATE_EPOCH: receipt.sourceDateEpoch });
  writeFileSync(join(out, `${role}-build.stderr.txt`), child.stderr);
  writeFileSync(join(out, `${role}-build.stdout.jsonl`), child.stdout);
  assert.equal(child.status, 0, child.stderr.slice(-10000));
  const { artifact, evidence } = directiveArtifacts(child.stdout, source, readText(join(source, "crates/vize_patina/Cargo.toml")), false);
  const retained = join(out, `${role}-directive-bench`);
  copyExecutable(artifact.executable, retained);
  receipt.roles[role] = { revision, binary: retained, sha256: sha256(readFileSync(retained)), argv, features: artifact.features, profile: artifact.profile, normalArtifacts: evidence };
  save();
  if (role === "head-twin") {
    const unitArgv = ["cargo", "test", "--locked", "--profile", "ci-opt", "-p", "vize_patina", "--lib", "--no-run", "--message-format=json-render-diagnostics"];
    const unit = command("callback-build", unitArgv, source, { ...process.env, CARGO_TARGET_DIR: target, SOURCE_DATE_EPOCH: receipt.sourceDateEpoch });
    assert.equal(unit.status, 0, unit.stderr.slice(-8000));
    const control = executableArtifact(cargoArtifacts(unit.stdout), "vize_patina");
    assert.equal(control.profile.test, true); assert.equal(control.profile.opt_level, "3");
    const binary = join(out, "callback-controls"); copyExecutable(control.executable, binary);
    receipt.roles[role].unitControls = { revision, binary, sha256: sha256(readFileSync(binary)), argv: unitArgv, features: control.features, profile: control.profile };
    const names = [
      ...["document_phase_is_cached_after_existing_metadata_without_rereading_traversal", "non_document_metadata_never_requests_a_jsx_template_phase", "listener_requirements_append_one_getter_read_and_are_cached_for_both_traversals", "an_explicit_requirement_packet_cannot_enable_the_template_phase_for_full_traversal"].map((name) => `markup::batch::tests::${name}`),
      ...["callback_order_preserves_real_phases_configured_rank_and_nested_exit", "callback_order_retains_all_unsuppressed_complete_diagnostics", "callback_order_preserves_comment_producers_between_real_visits"].map((name) => `linter::engine::sfc::facade::tests::callback_order::${name}`),
    ];
    const list = command("callback-list", [binary, "--list"], source);
    assert.equal(list.status, 0);
    for (const [index, name] of names.entries()) {
      assert(list.stdout.split("\n").includes(`${name}: test`), `missing control ${name}`);
      const result = command(`callback-${index}`, [binary, "--exact", name, "--nocapture"], source);
      assert.equal(result.status, 0, result.stdout + result.stderr);
      assert.match(result.stdout, /test result: ok\. 1 passed; 0 failed; 0 ignored;/);
    }
    writeJson(join(out, "executed-callback-controls.json"), names, true);
  }
  rmSync(target, { recursive: true });
}
for (const role of ["base", "head"] as const) {
  const build = receipt.roles[role]; assert(build);
  for (const [label, argv] of [
    ["symbols", ["nm", "-S", "-C", build.binary]],
    ["assembly", ["objdump", "-d", "-C", "--no-show-raw-insn", "--section=.text", build.binary]],
  ] as const) {
    const result = command(`${role}-${label}`, [...argv], source);
    assert.equal(result.status, 0, result.stderr);
    if (label === "symbols") writeFileSync(join(out, `${role}-constructor-symbols.txt`), result.stdout.split("\n").filter((line) => /MarkupRules.*::new|davinci_markup|lint_markup/.test(line)).join("\n"));
    if (label === "assembly") {
      const functions = result.stdout.split(/(?=^[0-9a-f]+ <[^\n]+>:$)/m);
      const selected = functions.filter((body) => /MarkupRules(?:::|>::)new|davinci_markup::davinci_markup|davinci_markup::davinci_l2_markup/.test(body));
      assert(selected.length > 0, "original benchmark caller disassembly missing");
      writeFileSync(join(out, `${role}-constructor-and-callers.asm`), selected.join("\n"));
    }
  }
}
for (const role of ["base", "head"] as const) {
  const original = receipt.roles[role];
  const twin = receipt.roles[`${role}-twin`];
  assert(original && twin);
  assert.equal(original.sha256, twin.sha256, JSON.stringify([role, "independent clean-build twin changed executable bytes"]));
}
const reports: Record<Role, Record<string, DirectiveReport[]>> = { base: {}, head: {}, "base-twin": {}, "head-twin": {} };
const ids = ["patina_jsx_markup_one_root", "patina_s2_markup_one_root"];
const criterionLive = join(source, "criterion-raw");
assert(!existsSync(criterionLive), "Criterion outputs must start absent");
Object.assign(receipt, { criterionHome: criterionLive, rawWallSamples: "Original Criterion60 iteration/time pairs per case; exact nearest-rank p50/p95 reconciled without harness modification" });
save();
for (let pair = 0; pair < 6; pair++) {
  for (const role of pair % 2 === 0 ? roles : [...roles].reverse()) {
    const build = receipt.roles[role];
    assert(build);
    const argv = ["taskset", "-c", String(receipt.affinityCpu), build.binary, "--bench", "--measurement-time", "0.2", "--warm-up-time", "0.2"];
    assert(!existsSync(criterionLive), "a previous process left Criterion output behind");
    let outputs: CapturedOutput[] = [];
    const child = command(`${role}-${pair}`, argv, source, { ...process.env, CRITERION_HOME: criterionLive }, (record) => {
      outputs = captureProcessOutputs(out, `${role}-${pair}`, [
        ...ids.map((bench) => ({ source: join(source, "tools/benchmarks/results/davinci", `${bench}.json`), name: `${bench}.json` })),
        { source: criterionLive, name: "criterion" },
      ]);
      for (const bench of ids) {
        const report = outputs.find((row) => row.source === join(source, "tools/benchmarks/results/davinci", `${bench}.json`));
        if (report?.available && report.kind === "file") writeFileSync(join(out, `${role}-${pair}-${bench}.json`), readFileSync(report.retained));
      }
      receipt.processes.push({ role, pair, argv, returncode: record.status, outputs });
      save();
    });
    writeFileSync(join(out, `${role}-${pair}.stdout.txt`), child.stdout);
    writeFileSync(join(out, `${role}-${pair}.stderr.txt`), child.stderr);
    assert.equal(child.status, 0, child.stdout.slice(-5000) + child.stderr.slice(-5000));
    const criterion = outputs.find((row) => row.source === criterionLive);
    assert(criterion?.available && criterion.kind === "directory", "original Criterion output directory is missing");
    for (const bench of ids) {
      const report = join(source, "tools/benchmarks/results/davinci", `${bench}.json`);
      const captured = outputs.find((row) => row.source === report);
      assert(captured?.available && captured.kind === "file", report);
      assert(statSync(captured.retained).isFile());
      const data = directiveReport(captured.retained);
      assert.equal(data.bench_id, bench);
      assert(data.rss_peak_bytes >= 0);
      const samples = originalCriterionSamples(criterion.retained, bench, data);
      writeJson(join(out, `${role}-${pair}-${bench}-raw-wall.json`), samples, true);
      (reports[role][bench] ??= []).push(data);
      unlinkSync(report);
    }
    rmSync(criterionLive, { recursive: true });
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
  for (const sample of [...base, ...head, ...baseTwin, ...headTwin]) {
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
    baseRssBytes: base.map((sample) => sample.rss_peak_bytes), headRssBytes: head.map((sample) => sample.rss_peak_bytes),
    baseTwinRssBytes: baseTwin.map((sample) => sample.rss_peak_bytes), headTwinRssBytes: headTwin.map((sample) => sample.rss_peak_bytes),
  });
}
writeJson(join(out, "receipt.json"), receipt, true);
writeJson(join(out, "summary.json"), summary, true);
console.log(JSON.stringify(summary, null, 2));
await directiveInstructions(root, source, out, requiredEnv("RUNNER_TEMP"), deadlineAtMs);
