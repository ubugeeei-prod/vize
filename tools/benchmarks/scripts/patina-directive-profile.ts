/** Frozen public-new and supplemental callback comparison; no automatic wall/RSS acceptance. */
import assert from "node:assert/strict";
import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { array, cargoArtifacts, copyExecutable, executableArtifact, firstAllowedCpu, median, number, object, pairedRatios, positiveNumber, readJson, readText, requiredEnv, sha256, string, writeJson } from "./patina-profile-support.ts";
import type { BuildReceipt, JsonValue } from "./patina-profile-support.ts";
import { directiveArtifacts } from "./patina-directive-artifacts.ts";
import type { DirectiveArtifactEvidence } from "./patina-directive-artifacts.ts";
import { callbackCases, callbackControls, callbackLibraries, callbackLinkArgv, directLinker, CALLBACK_PROTOCOL_SHA, CALLBACK_SOURCE_SHA } from "./patina-directive-callback.ts";
import type { CallbackLibraries } from "./patina-directive-callback.ts";
import { directiveInstructions } from "./patina-directive-instructions.ts";
import { prepareInstructionGnuplot, verifyValgrindTools } from "./patina-directive-valgrind.ts";
import { assertFreshTarget, captureProcessOutputs, retainedCommand } from "./patina-command.ts";
import type { CapturedOutput, CommandEvidence } from "./patina-command.ts";
import { COMPACT_UNITS, SEMANTIC_UNITS, SEMANTIC_INTEGRATION, validateExactTest, validateLayout } from "./patina-directive-admission.ts";

type Role = "base" | "head" | "base-twin" | "head-twin";
interface DirectiveBuildReceipt extends BuildReceipt { normalArtifacts: DirectiveArtifactEvidence; callback: { binary: string; sha256: string; libraries: CallbackLibraries; argv: string[] } }
interface DirectiveReport {
  bench_id: string;
  allocs: number;
  fixture: JsonValue;
  harness_version: JsonValue;
  wall_ns: { p50: number; p95: number };
  alloc_bytes_peak: number;
  rss_peak_bytes: number;
}
interface ProcessReceipt { family: "original" | "callback"; role: Role; pair: number; argv: string[]; returncode: number | null; outputs: CapturedOutput[] }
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
  wallP95: { baseNs: number[]; headNs: number[]; baseTwinNs: number[]; headTwinNs: number[]; pairedRatios: number[]; twinPairedRatios: number[]; baseAARatios: number[]; headAARatios: number[]; combinedPairedRatios: number[] };
  wallP50: { pairedRatios: number[]; twinPairedRatios: number[]; baseAARatios: number[]; headAARatios: number[]; combinedPairedRatios: number[] };
  rssByteDifferences: { headMinusBase: number[]; headTwinMinusBaseTwin: number[]; baseTwinMinusBase: number[]; headTwinMinusHead: number[] };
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


const BASE = "a857d191a8a7def3f5390a7f55321df6268b9260";
const HEAD = "a83085c49fb8e9269805acbd445fcd1499243b6a";
const PRODUCT_PATH = "crates/vize_patina/src/markup/batch.rs";
const COMPACT_PATH = "crates/vize_patina/src/markup/batch/directive_indices.rs";
const COMPACT_TEST_PATH = "crates/vize_patina/src/markup/batch/directive_indices/tests.rs";
const PROTOCOL_TEST = "tests/tooling/level-instruction-counts.test.mjs";
const PROTOCOL_TEST_SHA = "a546cd72475046397be3f9dc449557aa54929a478bc9fe0ce8a0f4fecd163dbd";

const root = requiredEnv("GITHUB_WORKSPACE");
const out = join(root, "patina-directive-performance");
assert(process.argv.includes("--full-comparison"), "only the frozen full comparison is authorized");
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
  processes: [] as ProcessReceipt[], rustc: "", cpu: "", affinityCpu: -1,


  profile: "release; workspace fat LTO / one codegen unit; cfg(test)=false normal benchmark libraries",
  performanceVerdict: "PENDING: original/supplemental wall/RSS/ASM require independent review; individual Ir regressions are a strict HOLD",
  rssMethod: "original harness process-wide peak growth; S2 executes after JSX in each process, so these are process-scoped diagnostics rather than independent per-case peaks",
  buildEnvironment: { rustflags: process.env.RUSTFLAGS ?? null, encodedRustflags: process.env.CARGO_ENCODED_RUSTFLAGS ?? null, rustcWrapper: process.env.RUSTC_WRAPPER ?? null },
  sourceDateEpoch: "",
  budget: { jobStartedSeconds, deadlineAtMs, workMinutes: 64, originalJobMinutes: 75, reservedCleanupAndArtifactMinutes: 11 },
  scope: "One frozen public-new and callback comparison; no green-job performance acceptance, full Patina Clippy or merge credit.",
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
  assert.equal(checked(["git", "rev-parse", "HEAD"], { cwd: source }).trim(), revision);
  assert.equal(checked(["git", "status", "--porcelain=v1", "--untracked-files=all"], { cwd: source }), "");
}
receipt.sourceDateEpoch = checked(["git", "show", "-s", "--format=%ct", "HEAD"], { cwd: join(root, "base") }).trim();
function git(args: string[]): string { return checked(["git", ...args], { cwd: join(root, "head") }); }
assert.equal(git(["rev-parse", "HEAD"]).trim(), HEAD);
assert.equal(checked(["git", "rev-parse", "HEAD"], { cwd: join(root, "base") }).trim(), BASE);
for (const side of ["base", "head"]) assert.equal(checked(["git", "status", "--porcelain=v1", "--untracked-files=all"], { cwd: join(root, side) }), "");
assert.equal(git(["rev-parse", `${BASE}^{tree}`]).trim(), "cbfd2d1bcf5ce1af070a324940be2f2b94bd27c2");
assert.equal(git(["rev-parse", `${HEAD}^{tree}`]).trim(), "deaef0da641c128959419499dc9636310900a9ee");
git(["merge-base", "--is-ancestor", BASE, HEAD]);
const changed = git(["diff", "--no-renames", "--name-only", BASE, HEAD]).trim().split("\n");
assert.deepEqual(changed, [PRODUCT_PATH, COMPACT_PATH, COMPACT_TEST_PATH]);
const baselineSource = git(["show", `${BASE}:${PRODUCT_PATH}`]);
const candidateSource = git(["show", `${HEAD}:${PRODUCT_PATH}`]);
assert.equal(sha256(baselineSource), "e2f09dd9ea2e42b58fcd522d8ee125e15792cfc09bdca73fedb48c46cbcdd2be");
assert.equal(sha256(candidateSource), "7127f594abd34b28152358dbc834df4e6c7034de710d8d4a09409526067dbc02");
const compactPins = [
  { path: COMPACT_PATH, sha256: "fd82f23fd0d7bce51c3795293956965b0f478e8f41ff1b4e7309c2b63de725f5" },
  { path: COMPACT_TEST_PATH, sha256: "5fe62925eaea18e2ba27834a3e44adc47e38d1aed0db116c648b0d0c7b06961f" },
];
for (const pin of compactPins) {
  const absent = command(`${phase}-absent-${basename(pin.path)}`, ["git", "cat-file", "-e", `${BASE}:${pin.path}`], join(root, "head"));
  assert.equal(absent.status, 128);
  assert.equal(sha256(git(["show", `${HEAD}:${pin.path}`])), pin.sha256);
}
const compactTests = git(["show", `${HEAD}:${COMPACT_TEST_PATH}`]);
const compactNames = [...compactTests.matchAll(/^#\[test\]\nfn ([a-z_]+)\(/gmu)].map((match) => `markup::batch::directive_indices::tests::${match[1]}`);
assert.deepEqual(compactNames, COMPACT_UNITS); assert.equal(compactNames.length, 5); assert.doesNotMatch(compactTests, /#\[ignore/u);
const entries = (revision: string): { path: string; blob: string }[] => git(["ls-tree", "-r", "-z", revision]).split("\0").filter(Boolean).map((entry) => {
  const split = entry.indexOf("\t"); assert(split > 0);
  const blob = entry.slice(0, split).split(" ")[2]; assert(blob);
  return { path: entry.slice(split + 1), blob };
});
const isLock = (path: string): boolean => /^(Cargo\.lock|pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|npm-shrinkwrap\.json)$/.test(basename(path));
const a = entries(BASE), b = entries(HEAD);
const locks = b.filter((entry) => isLock(entry.path)), manifests = b.filter((entry) => basename(entry.path) === "Cargo.toml");
assert.equal(locks.length, 49); assert.equal(manifests.length, 77);
assert.deepEqual(a.filter((entry) => isLock(entry.path)), locks);
assert.deepEqual(a.filter((entry) => basename(entry.path) === "Cargo.toml"), manifests);
const commonPaths = ["Cargo.toml", "Cargo.lock", ".cargo/config.toml", "crates/vize_patina/benches/davinci_markup.rs", "tools/benchmarks/crates/davinci_harness/src/stage.rs", "tools/benchmarks/crates/davinci_harness/src/lib.rs", "tools/benchmarks/crates/davinci_harness/src/instruction.rs", "tools/benchmarks/crates/davinci_harness/src/alloc.rs", "tools/benchmarks/crates/davinci_harness/src/report.rs", "docs/davinci/plan/budgets.toml", "tools/commands/davinci/bench-compare.rs", "tools/benchmarks/scripts/instruction-counts-lib.mjs"];
const common = commonPaths.map((path) => {
  const before = git(["show", `${BASE}:${path}`]), after = git(["show", `${HEAD}:${path}`]);
  assert.equal(before, after, `measurement source changed: ${path}`);
  return { path, sha256: sha256(after) };
});
const controlPins = [
  {
    "path": "crates/vize_patina/src/linter/engine/sfc/facade/tests/callback_order.rs",
    "sha256": "2bda58c9e3a9a2f8e6b86e3b0535d0595fc21458ba519000ae19c5f71bbfbcc1"
  },
  {
    "path": "crates/vize_patina/src/markup/rule/tests.rs",
    "sha256": "955d2b92f69ce0e35cd8d5f34bbee2ec29b93895ac3a5c52c038d0b4aa2bf5e0"
  },
  {
    "path": "crates/vize_patina/src/linter/engine/sfc/facade/tests/text_order.rs",
    "sha256": "c43ae50c8b13352839ef6d45726fcf321789b2617f31f535b20a36a0135a8c7c"
  },
  {
    "path": "crates/vize_patina/tests/main.rs",
    "sha256": "4927b0717c0e62152175944008ad8405b03a20512a8f562fe0ddf3f4309e739e"
  },
  {
    "path": "crates/vize_patina/tests/deprecation_report_spans.rs",
    "sha256": "73e0c4daf31203e7643b8307d98b220c4362e74c8d4dfd1272da70765985a6bb"
  },
  {
    "path": "crates/vize_patina/tests/attribute_order_spreads.rs",
    "sha256": "328ed516d112efb9f59306f0205e1814807701cada4d0c85cb26c3822cdf0f8c"
  },
  {
    "path": "crates/vize_patina/tests/fixtures/deprecation-report-spans/cases.json",
    "sha256": "26920f16be90a6ef77b5b355475bd1e1e3af421e5ab5d54b6ab5d5c6d6f0648d"
  },
  {
    "path": "tests/_fixtures/differential/linter/attribute-order-spreads/cases.json",
    "sha256": "a506b97b8af20c5aece0a2462222347783b928eb525c19bbd06942d03a77ce0e"
  },
  {
    "path": "tests/_fixtures/differential/linter/attribute-order-spreads/original-matrix-observations.json",
    "sha256": "b7a58061590c58872c695aea0323960c0bc9b5997cb38c34ac4cb42eef06d951"
  },
  {
    "path": "rust-toolchain.toml",
    "sha256": "5c4f5d5814e976d73b393237363dee5bd8c422e901b7a3dcd4c2cffef42049d7"
  }
] as const;
for (const pin of controlPins) {
  for (const revision of [BASE, HEAD]) assert.equal(sha256(git(["show", `${revision}:${pin.path}`])), pin.sha256, `control source changed: ${pin.path}`);
}
const budgets = git(["show", `${HEAD}:docs/davinci/plan/budgets.toml`]);
for (const [id, ceiling] of [["patina_jsx_markup_one_root", 0], ["patina_s2_markup_one_root", 7]] as const) {
  const row = budgets.split("\n").find((line) => line.startsWith(id + " = ")); assert(row);
  assert.match(row, new RegExp(`allocs = ${ceiling}(?:,| )`, "u"));
}
const baseTests = baselineSource.slice(baselineSource.indexOf("#[cfg(test)]"));
const headTests = candidateSource.slice(candidateSource.indexOf("#[cfg(test)]"));
assert.notEqual(baseTests, baselineSource); assert.equal(headTests, baseTests);
const manifest = git(["show", `${HEAD}:Cargo.toml`]);
assert.match(manifest, /\[profile\.release\][\s\S]*?lto = "fat"\ncodegen-units = 1/);
assert.doesNotMatch(manifest, /\[profile\.bench\]/);
assert.deepEqual(Object.keys(process.env).filter((key) => /^CARGO_PROFILE_(RELEASE|BENCH)_/.test(key)), [], "environment profile overrides would escape the shipping profile");
assert.match(git(["show", `${HEAD}:tools/benchmarks/crates/davinci_harness/src/lib.rs`]), /SAMPLE_SIZE: usize = 60/);
receipt.source = { baseTree: git(["rev-parse", `${BASE}^{tree}`]).trim(), headTree: git(["rev-parse", `${HEAD}^{tree}`]).trim(), changed, common, controlPins, compactPins, compactControls: compactNames, originalBatchTestsSha256: sha256(baseTests), locks, manifests };
const productPatch = join(out, "product.patch");
writeFileSync(productPatch, git(["diff", "--binary", "--full-index", "--no-renames", "--no-ext-diff", "--no-textconv", "--diff-algorithm=myers", BASE, HEAD]));
assert.equal(sha256(readFileSync(productPatch)), "c89be383f3a66a7b55f842e691ea17579252eeaaea01d2d0e365f8a007ef67d3");
const inverse = join(out, `${phase}-inverse.index`), inverseEnv = { ...process.env, GIT_INDEX_FILE: inverse };
assertFreshTarget(inverse);
assert.equal(command(`${phase}-inverse-read`, ["git", "read-tree", HEAD], join(root, "head"), inverseEnv).status, 0);
assert.equal(command(`${phase}-inverse-apply`, ["git", "apply", "--cached", "--reverse", "--binary", productPatch], join(root, "head"), inverseEnv).status, 0);
const recovered = command(`${phase}-inverse-tree`, ["git", "write-tree"], join(root, "head"), inverseEnv); assert.equal(recovered.status, 0); assert.equal(recovered.stdout.trim(), receipt.source.baseTree);
Object.assign(receipt.source, { canonicalPatchSha256: sha256(readFileSync(productPatch)), inverseRecovered: recovered.stdout.trim(), inverseIndexSha256: sha256(readFileSync(inverse)) });
const callbackPlan = object(JSON.parse(readFileSync(join(root, "tools/benchmarks/scripts/patina-directive-callback-protocol.json"), "utf8")));
assert.equal(sha256(readFileSync(join(root, "tools/benchmarks/scripts/patina-directive-callback-protocol.json"))), CALLBACK_PROTOCOL_SHA);
assert.equal(sha256(readFileSync(join(root, "tools/benchmarks/scripts/patina-directive-callback.rs"))), CALLBACK_SOURCE_SHA);
for (const raw of array(callbackPlan.owningSources)) { const pin = object(raw); assert.equal(sha256(git(["show", HEAD + ":" + string(pin.path)])), pin.sha256); }
Object.assign(receipt.source, { callbackSourceSha256: CALLBACK_SOURCE_SHA, callbackProtocolSha256: CALLBACK_PROTOCOL_SHA, callbackCases: callbackCases() });
for (const revision of [BASE, HEAD]) assert.equal(sha256(git(["show", revision + ":" + PROTOCOL_TEST])), PROTOCOL_TEST_SHA);
save();
if (phase === "preflight") {
  assert.equal(sha256(readFileSync(join(root, "head", PROTOCOL_TEST))), PROTOCOL_TEST_SHA);
  const controls = command("preflight-original-instruction-protocol", [process.execPath, "--test", join(root, "head", PROTOCOL_TEST)], root); assert.equal(controls.status, 0, controls.stderr);
  const counts = Object.fromEntries([...controls.stdout.matchAll(/^(?:#|ℹ)\s+(tests|pass|fail|cancelled|skipped|todo)\s+([0-9]+)\s*$/gmu)].map((match) => [match[1], Number(match[2])]));
  assert.deepEqual(counts, { tests: 13, pass: 13, fail: 0, cancelled: 0, skipped: 0, todo: 0 });
  Object.assign(receipt, { instructionProtocolControls: { sourcePath: PROTOCOL_TEST, sourceSha256: PROTOCOL_TEST_SHA, status: controls.status, counts } }); save(); process.exit(0);
}
const preflightPath = join(out, "preflight-receipt.json"), preflight = object(readJson(preflightPath));
assert.equal(preflight.driver, receipt.driver); assert.equal(preflight.base, BASE); assert.equal(preflight.head, HEAD);
const protocolControls = object(preflight.instructionProtocolControls); assert.equal(protocolControls.sourceSha256, PROTOCOL_TEST_SHA); assert.equal(protocolControls.status, 0); assert.deepEqual(protocolControls.counts, { tests: 13, pass: 13, fail: 0, cancelled: 0, skipped: 0, todo: 0 });
Object.assign(receipt, { instructionProtocolPreflight: { path: preflightPath, sha256: sha256(readFileSync(preflightPath)), controls: protocolControls } }); save();
assert.equal(process.platform, "linux", "directive CPU affinity requires Linux /proc/self/status");
assert.equal(process.arch, "x64"); assert.equal(process.version, "v24.14.0");
for (const key of ["RUSTFLAGS", "CARGO_ENCODED_RUSTFLAGS", "RUSTC", "RUSTC_WRAPPER", "RUSTC_WORKSPACE_WRAPPER", "CARGO_BUILD_RUSTC", "CARGO_BUILD_RUSTC_WRAPPER", "CARGO_BUILD_RUSTC_WORKSPACE_WRAPPER", "CARGO_BUILD_TARGET", "CARGO_BUILD_BUILD_DIR", "CARGO_BUILD_RUSTFLAGS", "CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUSTFLAGS"]) assert(!(key in process.env), "unexpected override, including an empty value: " + key);
verifyValgrindTools(root);
directLinker(root, false);
receipt.rustc = checked(["rustc", "-Vv"]);
assert.match(receipt.rustc, /^rustc 1\.100\.0 /u);
receipt.cpu = checked(["lscpu"]);
receipt.affinityCpu = firstAllowedCpu(readText("/proc/self/status"));
const source = join(root, "measurement-source");
checked(["git", "clone", "--no-hardlinks", join(root, "head"), source]);
const target = join(requiredEnv("RUNNER_TEMP"), "patina-directive-target");
assertFreshTarget(target);
const roles: Role[] = ["base", "head", "base-twin", "head-twin"];
for (const role of roles) {
  verifyValgrindTools(root);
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
  const libraries = callbackLibraries(child.stdout, source, false);
  const callbackBinary = join(out, role + "-callback-bench");
  const callbackArgv = callbackLinkArgv(root, callbackBinary, libraries, false);
  assert.equal(command(role + "-callback-link", callbackArgv, source, { ...process.env, SOURCE_DATE_EPOCH: receipt.sourceDateEpoch }).status, 0);
  if (role === "base" || role === "head") { const lib = libraries.libraries.find((row) => row.name === "vize_patina"); assert(lib); copyFileSync(lib.path, join(out, role + "-normal-patina.rlib"), constants.COPYFILE_EXCL); }
  receipt.roles[role] = { revision, binary: retained, sha256: sha256(readFileSync(retained)), argv, features: artifact.features, profile: artifact.profile, normalArtifacts: evidence, callback: { binary: callbackBinary, sha256: sha256(readFileSync(callbackBinary)), libraries, argv: callbackArgv } };
  if (role === "base" || role === "head") {
    const patina = libraries.libraries.find((row) => row.name === "vize_patina"); assert(patina);
    const layoutBinary = join(out, role + "-normal-layout"), layoutSource = join(root, "tools/benchmarks/scripts/patina-directive-layout-normal.rs");
    const link = ["rustc", "--edition=2024", "-C", "opt-level=3", "-C", "lto=fat", "-C", "codegen-units=1", "-C", "debug-assertions=off", ...directLinker(root, false), "--error-format=json", "--extern", "vize_patina=" + patina.path, ...libraries.search.flatMap((path) => ["-L", "dependency=" + path]), ...libraries.native.flatMap((path) => ["-L", path]), layoutSource, "-o", layoutBinary];
    assert.equal(command(role + "-layout-link", link, source).status, 0);
    const rawLayout = command(role + "-layout-run", [layoutBinary], source);
    Object.assign(receipt, { [role + "LayoutRaw"]: { ...rawLayout, prediction: role === "head" ? 912 : 904, performanceAcceptance: false } }); save();
    assert.equal(rawLayout.status, 0); validateLayout(rawLayout.stdout, role === "head");
  }
  save();
  for (const dependency of [...libraries.dependencies, ...libraries.nativeDependencies]) assert.equal(sha256(readFileSync(dependency.path)), dependency.sha256);
  rmSync(target, { recursive: true });
}
const controlsTarget = join(requiredEnv("RUNNER_TEMP"), "patina-full-controls"); assertFreshTarget(controlsTarget);
const controlArgv = ["cargo", "test", "--locked", "--profile", "ci-opt", "-p", "vize_patina", "--lib", "--test", "integration", "--no-run", "--message-format=json-render-diagnostics"];
const controlEnv = { ...process.env, CARGO_TARGET_DIR: controlsTarget, SOURCE_DATE_EPOCH: receipt.sourceDateEpoch };
const controlBuild = command("semantic-controls-build", controlArgv, source, controlEnv); assert.equal(controlBuild.status, 0);
const executedControls: string[] = [];
const compiledControls = controlBuild.stdout.split(/\r?\n/u).filter(Boolean).map((line) => object(JSON.parse(line))).filter((row) => row.reason === "compiler-artifact" && row.executable !== null && string(row.package_id).startsWith("path+" + pathToFileURL(join(source, "crates/vize_patina")).href + "#"));
assert.equal(compiledControls.length, 2);
for (const [kind, names] of [["vize_patina", SEMANTIC_UNITS], ["integration", SEMANTIC_INTEGRATION]] as const) {
  const artifact = executableArtifact(cargoArtifacts(controlBuild.stdout), kind); assert.equal(artifact.profile.test, true); assert.equal(artifact.profile.opt_level, "3"); assert.equal(artifact.profile.debug_assertions, false); assert.equal(artifact.profile.overflow_checks, false); assert.deepEqual(artifact.features, []);
  const matching = compiledControls.filter((row) => object(row.target).name === kind); assert.equal(matching.length, 1); const raw = matching[0]; assert(raw);
  assert.equal(object(raw.target).src_path, join(source, kind === "vize_patina" ? "crates/vize_patina/src/lib.rs" : "crates/vize_patina/tests/main.rs"));
  assert.deepEqual(object(raw.target).kind, kind === "vize_patina" ? ["lib"] : ["test"]); assert.equal(raw.fresh, false);
  const binary = join(out, kind + "-semantic-controls"); copyExecutable(artifact.executable, binary);
  writeJson(join(out, kind + "-semantic-controls-artifact.json"), { artifact: raw, binary, sha256: sha256(readFileSync(binary)) }, true);
  const listed = command(kind + "-controls-list", [binary, "--list"], source, controlEnv); assert.equal(listed.status, 0);
  for (const [index, name] of names.entries()) { assert(listed.stdout.split("\n").includes(name + ": test")); const run = command(kind + "-control-" + index, [binary, "--exact", name, "--show-output", "--test-threads=1"], source, controlEnv); assert.equal(run.status, 0); validateExactTest(run.stdout, name); executedControls.push(name); }
}
assert.equal(executedControls.length, 18); assert.equal(new Set(executedControls).size, 18); writeJson(join(out, "executed-semantic-controls.json"), executedControls, true);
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
      const selected = functions.filter((body) => /MarkupRules(?:::|>::)(?:new|populate)|davinci_markup::davinci_markup|davinci_markup::davinci_l2_markup/.test(body));
      assert(selected.some((body) => /davinci_markup::davinci_markup/u.test(body))); assert(selected.some((body) => /davinci_markup::davinci_l2_markup/u.test(body)));
      writeFileSync(join(out, `${role}-constructor-and-callers.asm`), selected.join("\n"));
    }
  }
}
for (const role of ["base", "head"] as const) {
  const callback = receipt.roles[role]?.callback; assert(callback);
  const asm = command(role + "-callback-assembly", ["objdump", "-d", "-C", "--no-show-raw-insn", "--section=.text", callback.binary], source); assert.equal(asm.status, 0);
  const selected = asm.stdout.split(/(?=^[0-9a-f]+ <[^\n]+>:$)/mu).filter((body) => /patina_callback_observer::dispatch|Probe.*enter_directive/u.test(body));
  assert(selected.some((body) => /dispatch/u.test(body))); assert(selected.some((body) => /Probe.*enter_directive/u.test(body))); writeJson(join(out, role + "-callback-selected-assembly.json"), { fullSha256: sha256(asm.stdout), selected }, true);
}
for (const role of ["base", "head"] as const) {
  const original = receipt.roles[role];
  const twin = receipt.roles[`${role}-twin`];
  assert(original && twin);
  assert.deepEqual(original.callback.libraries.libraries.map((row) => [row.name, row.sha256]), twin.callback.libraries.libraries.map((row) => [row.name, row.sha256]), "normal library twin hashes changed");
  assert.equal(original.callback.sha256, twin.callback.sha256, "callback independent twins changed ELF bytes");
  assert.equal(original.sha256, twin.sha256, JSON.stringify([role, "independent clean-build twin changed executable bytes"]));
}
const reports: Record<Role, Record<string, DirectiveReport[]>> = { base: {}, head: {}, "base-twin": {}, "head-twin": {} };
const ids = ["patina_jsx_markup_one_root", "patina_s2_markup_one_root"];
const criterionLive = join(source, "criterion-raw");
assert(!existsSync(criterionLive), "Criterion outputs must start absent");
Object.assign(receipt, { criterionHome: criterionLive, rawWallSamples: "Criterion60 iteration/time pairs per case; exact nearest-rank p50/p95 reconciled. Six process pairs are the independent units, not 60 samples.", roleSchedule: Array.from({ length: 6 }, (_, pair) => ({ pair, roles: pair % 2 === 0 ? roles : [...roles].reverse(), logicalOrder: pair % 2 === 0 ? "ABAB" : "BABA" })) });
save();
for (let pair = 0; pair < 6; pair++) {
  for (const role of pair % 2 === 0 ? roles : [...roles].reverse()) {
    const build = receipt.roles[role];
    assert(build);
    for (const family of ["original", "callback"] as const) {
    const selectedIds = family === "original" ? ids : callbackCases().map((row) => row.id);
    const label = `${role}-${pair}${family === "callback" ? "-callback" : ""}`;
    const argv = ["taskset", "-c", String(receipt.affinityCpu), family === "original" ? build.binary : build.callback.binary, "--bench", "--measurement-time", "0.2", "--warm-up-time", "0.2"];
    assert(!existsSync(criterionLive), "a previous process left Criterion output behind");
    for (const bench of selectedIds) assert(!existsSync(join(source, "tools/benchmarks/results/davinci", bench + ".json")), "stale report before process");
    let outputs: CapturedOutput[] = [];
    const child = command(label, argv, source, { ...process.env, CRITERION_HOME: criterionLive }, (record) => {
      outputs = captureProcessOutputs(out, label, [
        ...selectedIds.map((bench) => ({ source: join(source, "tools/benchmarks/results/davinci", `${bench}.json`), name: `${bench}.json` })),
        { source: criterionLive, name: "criterion" },
      ]);
      for (const bench of selectedIds) {
        const report = outputs.find((row) => row.source === join(source, "tools/benchmarks/results/davinci", `${bench}.json`));
        if (report?.available && report.kind === "file") writeFileSync(join(out, `${role}-${pair}-${bench}.json`), readFileSync(report.retained));
      }
      receipt.processes.push({ family, role, pair, argv, returncode: record.status, outputs });
      save();
    });
    writeFileSync(join(out, `${label}.stdout.txt`), child.stdout);
    writeFileSync(join(out, `${label}.stderr.txt`), child.stderr);
    assert.equal(child.status, 0, child.stdout.slice(-5000) + child.stderr.slice(-5000));
    if (family === "callback") writeJson(join(out, label + "-controls.json"), callbackControls(child.stdout), true);
    const criterion = outputs.find((row) => row.source === criterionLive);
    assert(criterion?.available && criterion.kind === "directory", "original Criterion output directory is missing");
    for (const bench of selectedIds) {
      const report = join(source, "tools/benchmarks/results/davinci", `${bench}.json`);
      const captured = outputs.find((row) => row.source === report);
      assert(captured?.available && captured.kind === "file", report);
      assert(statSync(captured.retained).isFile());
      const data = directiveReport(captured.retained);
      assert.equal(data.bench_id, bench);
      assert.equal(data.fixture, family === "callback" ? "synthetic:directive-dispatch" : bench === ids[0] ? "synthetic:jsx-one-root-gallery" : "synthetic:l2-one-root-gallery");
      if (family === "callback") assert.equal(data.alloc_bytes_peak, 0, "callback zero-call windows must also retain zero peak allocated bytes");
      assert(data.rss_peak_bytes >= 0);
      const samples = originalCriterionSamples(criterion.retained, bench, data);
      writeJson(join(out, `${role}-${pair}-${bench}-raw-wall.json`), samples, true);
      (reports[role][bench] ??= []).push(data);
      unlinkSync(report);
    }
    rmSync(criterionLive, { recursive: true });
    }
  }
}
const summary: Summary[] = [];
for (const [bench, baselineAllocs, ceiling] of [
  ["patina_jsx_markup_one_root", 1, 0],
  ["patina_s2_markup_one_root", 8, 7],
...callbackCases().map((row) => [row.id, 0, 0] as const),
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
  const a95 = base.map((sample) => sample.wall_ns.p95), b95 = head.map((sample) => sample.wall_ns.p95), ta95 = baseTwin.map((sample) => sample.wall_ns.p95), tb95 = headTwin.map((sample) => sample.wall_ns.p95);
  const sum = (left: number[], right: number[]): number[] => left.map((value, index) => { const other = right[index]; assert(other !== undefined); return value + other; });
  const difference = (left: DirectiveReport[], right: DirectiveReport[]): number[] => left.map((value, index) => { const other = right[index]; assert(other); return value.rss_peak_bytes - other.rss_peak_bytes; });
  summary.push({
    bench,
    baseAAWallRatio: median(pairedRatios(a, ta)), headAAWallRatio: median(pairedRatios(b, tb)),
    twinPairedWallRatio: median(pairedRatios(ta, tb)), combinedPairedWallRatio: median(pairedRatios(combinedBase, combinedHead)),
    baseAllocs: base.map((sample) => sample.allocs), headAllocs: head.map((sample) => sample.allocs), unchangedCeiling: ceiling,
    baseWallNs: a, headWallNs: b, pairedWallRatio: median(pairedRatios(a, b)),
    basePeakAllocBytes: base.map((sample) => sample.alloc_bytes_peak), headPeakAllocBytes: head.map((sample) => sample.alloc_bytes_peak),
    baseRssBytes: base.map((sample) => sample.rss_peak_bytes), headRssBytes: head.map((sample) => sample.rss_peak_bytes),
    baseTwinRssBytes: baseTwin.map((sample) => sample.rss_peak_bytes), headTwinRssBytes: headTwin.map((sample) => sample.rss_peak_bytes),
    wallP50: { pairedRatios: pairedRatios(a, b), twinPairedRatios: pairedRatios(ta, tb), baseAARatios: pairedRatios(a, ta), headAARatios: pairedRatios(b, tb), combinedPairedRatios: pairedRatios(combinedBase, combinedHead) },
    wallP95: { baseNs: a95, headNs: b95, baseTwinNs: ta95, headTwinNs: tb95, pairedRatios: pairedRatios(a95, b95), twinPairedRatios: pairedRatios(ta95, tb95), baseAARatios: pairedRatios(a95, ta95), headAARatios: pairedRatios(b95, tb95), combinedPairedRatios: pairedRatios(sum(a95, ta95), sum(b95, tb95)) },
    rssByteDifferences: { headMinusBase: difference(head, base), headTwinMinusBaseTwin: difference(headTwin, baseTwin), baseTwinMinusBase: difference(baseTwin, base), headTwinMinusHead: difference(headTwin, head) },
  });
}
writeJson(join(out, "receipt.json"), receipt, true);
writeJson(join(out, "summary.json"), summary, true);
console.log(JSON.stringify(summary, null, 2));
assert.equal(receipt.processes.length, 48);
assert.equal(receipt.processes.filter((row) => row.family === "original").length, 24); assert.equal(receipt.processes.filter((row) => row.family === "callback").length, 24);
const reportCount = Object.values(reports).reduce((total, role) => total + Object.values(role).reduce((sum, rows) => sum + rows.length, 0), 0); assert.equal(reportCount, 288);
Object.assign(receipt, { retainedNormalCounts: { processes: 48, originalReports: 48, supplementalReports: 240, reports: reportCount, rawCriterionSamples: reportCount * 60 }, interpretation: "All wall p50/p95, A/A and RSS differences are descriptive PENDING independent manual review. No confidence interval or automatic wall/RSS threshold is applied." }); save();
prepareInstructionGnuplot(root, deadlineAtMs);
await directiveInstructions(root, source, out, requiredEnv("RUNNER_TEMP"), deadlineAtMs);
