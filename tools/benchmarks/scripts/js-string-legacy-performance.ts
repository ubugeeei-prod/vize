/** Prospective normal-library UTF-8 compatibility measurement; no UTF-16 timing claim. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";
import { assertFreshTarget, retainedCommand } from "./patina-command.ts";
import type { CommandEvidence } from "./patina-command.ts";
import { array, firstAllowedCpu, number, object, parseJson, requiredEnv, sha256, string, writeJson } from "./patina-profile-support.ts";
import type { JsonObject } from "./patina-profile-support.ts";

export const BASE = "ec062b5343ba8ce917b3c621124f6516ae05a0cb";
export const HEAD = "cd6196b54660c51276b1d744ea089e54e8ba70dd";
export const SAMPLES = 60;
export const ITERATIONS = 20_000;
export const FIXTURES = ["", "plain ASCII path/name/value 0123456789", "雪😀\u2028\u2029", "\0\u0001\b\t\n\f\r\"\\", "�D800", "begin:" + "abcdefghijklmnopqrstuvwxyz0123456789".repeat(8) + ":end"];

// Both sides compile these IDENTICAL bytes. This contains only the original public
// UTF-8 entry point; candidate APIs do not change the observed program's layout.
export const OBSERVER = String.raw`use std::alloc::{GlobalAlloc, Layout, System};
use std::hint::black_box;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Instant;
use vize_l0::js_string::push_js_string_literal;
struct Counter;
static ACTIVE: AtomicBool = AtomicBool::new(false);
static CALLS: AtomicU64 = AtomicU64::new(0);
static REALLOCS: AtomicU64 = AtomicU64::new(0);
static BYTES: AtomicU64 = AtomicU64::new(0);
fn allocation(size: usize, reallocation: bool) {
    if ACTIVE.load(Ordering::Relaxed) {
        CALLS.fetch_add(1, Ordering::Relaxed);
        BYTES.fetch_add(size as u64, Ordering::Relaxed);
        if reallocation {
            REALLOCS.fetch_add(1, Ordering::Relaxed);
        }
    }
}
unsafe impl GlobalAlloc for Counter {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        allocation(layout.size(), false);
        unsafe { System.alloc(layout) }
    }
    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        allocation(layout.size(), false);
        unsafe { System.alloc_zeroed(layout) }
    }
    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        unsafe { System.dealloc(ptr, layout) }
    }
    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        allocation(size, true);
        unsafe { System.realloc(ptr, layout, size) }
    }
}
#[global_allocator]
static ALLOCATOR: Counter = Counter;
fn workload(output: &mut vize_l0::String, fixtures: &[String]) {
    for _ in 0..20_000 {
        for input in fixtures {
            output.clear();
            output.push_str("PFX");
            push_js_string_literal(output, black_box(input.as_str()));
            black_box(output.as_str());
        }
    }
}
fn main() {
    let fixtures = vec![
        String::new(),
        "plain ASCII path/name/value 0123456789".into(),
        "雪😀\u{2028}\u{2029}".into(),
        "\0\u{1}\u{8}\t\n\u{c}\r\"\\".into(),
        "�D800".into(),
        format!(
            "begin:{}:end",
            "abcdefghijklmnopqrstuvwxyz0123456789".repeat(8)
        ),
    ];
    let mut output = vize_l0::String::with_capacity(4096);
    let outputs: Vec<_> = fixtures
        .iter()
        .map(|input| {
            output.clear();
            output.push_str("PFX");
            push_js_string_literal(&mut output, input);
            serde_json::json!({"input":input,"output":output.as_str()})
        })
        .collect();
    for _ in 0..5 {
        workload(&mut output, &fixtures);
    }
    let mut samples = Vec::with_capacity(60);
    ACTIVE.store(true, Ordering::Relaxed);
    for _ in 0..60 {
        let start = Instant::now();
        workload(&mut output, &fixtures);
        let elapsed = start.elapsed().as_nanos();
        samples.push(u64::try_from(elapsed).expect("elapsed fits u64"));
    }
    ACTIVE.store(false, Ordering::Relaxed);
    println!(
        "{}",
        serde_json::json!({"schema":1,"iterations":20_000,"warmups":5,"samplesNs":samples,"outputs":outputs,"allocationCalls":CALLS.load(Ordering::Relaxed),"reallocations":REALLOCS.load(Ordering::Relaxed),"allocatedBytes":BYTES.load(Ordering::Relaxed)})
    );
}
`;

export type Side = "base" | "head";
export interface ProcessPlan { label: string; side: Side; family: "aa" | "abba"; block: number; position: number }
export function processPlan(): ProcessPlan[] {
  const rows: ProcessPlan[] = [];
  for (let block = 0; block < 4; block++) for (let position = 0; position < 2; position++) rows.push({ label: `aa-${block}-${position}`, side: "base", family: "aa", block, position });
  for (let block = 0; block < 8; block++) for (const [position, side] of (["base", "head", "head", "base"] as const).entries()) rows.push({ label: `abba-${block}-${position}`, side, family: "abba", block, position });
  assert.equal(rows.length, 40); return rows;
}
export interface Measurement { samplesNs: number[]; outputs: JsonObject[] }
export function measurement(stdout: string): Measurement {
  const r = object(parseJson(stdout)); assert.deepEqual(Object.keys(r).sort(), ["allocatedBytes", "allocationCalls", "iterations", "outputs", "reallocations", "samplesNs", "schema", "warmups"]);
  assert.equal(r.schema, 1); assert.equal(r.iterations, ITERATIONS); assert.equal(r.warmups, 5);
  for (const key of ["allocationCalls", "reallocations", "allocatedBytes"]) assert.equal(r[key], 0, `${key} must remain exactly zero inside the preallocated window`);
  const samplesNs = array(r.samplesNs).map(number); assert.equal(samplesNs.length, SAMPLES); assert(samplesNs.every((v) => Number.isSafeInteger(v) && v > 0));
  const outputs = array(r.outputs).map(object); assert.equal(outputs.length, FIXTURES.length);
  for (const [index, row] of outputs.entries()) {
    assert.deepEqual(Object.keys(row).sort(), ["input", "output"]); assert.equal(row.input, FIXTURES[index]);
    const emitted = string(row.output); assert(emitted.startsWith("PFX"));
    const result: unknown = runInNewContext(emitted.slice(3), Object.create(null), { timeout: 1000, contextCodeGeneration: { strings: false, wasm: false } });
    assert.equal(result, row.input, "independent JS runtime must recover the original string");
  }
  return { samplesNs, outputs };
}
export function quantile(values: readonly number[], fraction: number): number {
  assert(values.length > 0 && fraction > 0 && fraction <= 1);
  const value = [...values].sort((a, b) => a - b)[Math.ceil(values.length * fraction) - 1]; assert(value !== undefined); return value;
}
export function interval(ratios: readonly number[]): { point: number; lower95: number; upper95: number } {
  assert(ratios.length === 4 || ratios.length === 8); assert(ratios.every((r) => Number.isFinite(r) && r > 0));
  const logs = ratios.map(Math.log), mean = logs.reduce((a, b) => a + b, 0) / logs.length;
  const variance = logs.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (logs.length - 1);
  // Two-sided Student-t 95% intervals, df3 or df7; process block is the unit.
  const t = ratios.length === 4 ? 3.182446305284263 : 2.364624251592784;
  const radius = t * Math.sqrt(variance / logs.length);
  return { point: Math.exp(mean), lower95: Math.exp(mean - radius), upper95: Math.exp(mean + radius) };
}
export function statistics(rows: readonly { plan: ProcessPlan; measurement: Measurement }[]) {
  assert.deepEqual(rows.map((r) => r.plan), processPlan());
  const summary = (family: "aa" | "abba", fraction: number) => {
    const ratios: number[] = [];
    for (let block = 0; block < (family === "aa" ? 4 : 8); block++) {
      const group = rows.filter((r) => r.plan.family === family && r.plan.block === block);
      const times = group.map((r) => quantile(r.measurement.samplesNs, fraction));
      if (family === "aa") { const [a, b] = times; assert(a && b); ratios.push(b / a); }
      else { const [a, b, c, d] = times; assert(a && b && c && d); ratios.push(Math.sqrt(b * c / (a * d))); }
    }
    return { ratios, ...interval(ratios) };
  };
  return { p50: { aa: summary("aa", 0.5), abba: summary("abba", 0.5) }, p95: { aa: summary("aa", 0.95), abba: summary("abba", 0.95) } };
}
export function accept(result: ReturnType<typeof statistics>): void {
  for (const [name, row] of Object.entries(result)) {
    assert(row.aa.lower95 >= 0.99 && row.aa.upper95 <= 1.01, `${name}: A/A uncertainty exceeds the prospective one-percent resolution`);
    assert(row.abba.point <= 1.0, `${name}: candidate point estimate is slower`);
    assert(row.abba.upper95 <= 1.01, `${name}: candidate upper confidence bound exceeds the prospective one-percent resolution`);
  }
}

export function identicalImages(base: Uint8Array, head: Uint8Array): { bytes: number; sha256: string } {
  assert(base.byteLength > 0); assert.equal(head.byteLength, base.byteLength);
  const baseHash = sha256(base), headHash = sha256(head);
  assert.equal(headHash, baseHash, "complete default release observer images must be byte-identical; no wall gate is waived");
  return { bytes: base.byteLength, sha256: baseHash };
}

async function main(): Promise<void> {
  const root = resolve(requiredEnv("GITHUB_WORKSPACE")), out = join(root, "js-string-legacy-performance"); mkdirSync(out, { recursive: true });
  const startedSeconds = Number(requiredEnv("VIZE_QUALIFICATION_STARTED_SECONDS")); assert(Number.isSafeInteger(startedSeconds) && startedSeconds > 0);
  const deadlineAtMs = startedSeconds * 1000 + 31 * 60 * 1000;
  const imageOnly = process.argv.includes("--image-only");
  const commands: CommandEvidence[] = [], results: { plan: ProcessPlan; measurement: Measurement }[] = [];
  const receipt: Record<string, unknown> = { scope: imageOnly ? "Causal source-repair proof: complete normal release legacy observer image equality only; zero new timing draws and no wall/native/whole CLI acceptance." : "Prospective legacy UTF-8 API wall/allocation and emitted-byte compatibility only. No UTF-16 performance, whole CLI, instruction-count, native-adoption or source-completeness credit.", base: BASE, head: HEAD, driver: requiredEnv("GITHUB_SHA"), outcome: "running", mode: imageOnly ? "compiled-image-equality-only" : "original-frozen-wall", priorIsolationImageFailure: { run: 47180873263, source: "1f2db64a0007b134e895b2e6af915c5159c5af81", outcome: "full image still differed; zero new timing draws" }, originalWallFailure: { run: 47177789498, driver: "5acc67cbc4a95e6e530d861b845485fc7d8a707b", source: "3b72d96cf408d3b51a66b244b8c32aa59a20b56d", outcome: "failed A/A and A/B uncertainty gates; all40 processes/2400 samples retained, no timing acceptance" }, commands, results, protocol: { processPlan: processPlan(), samples: SAMPLES, iterations: ITERATIONS, observerSha256: sha256(OBSERVER), profile: "release", lto: "fat", codegenUnits: 1, normalLibraryTest: false, features: ["default"], defaultFeaturePayload: [], workMinutes: 31, jobMinutes: 40, reserveMinutes: 9, confidenceUnit: "process block, two-sided Student-t 95% log ratio", gate: "both p50/p95: A/A full 95% interval inside [0.99,1.01], A/B point<=1.0 and upper95<=1.01; exact-zero allocation/reallocation/bytes and exact-equal emitted bytes", uncertainty: "One-percent prospective wall resolution. No favorable rerun or gate replacement." } };
  const save = () => writeJson(join(out, "receipt.json"), receipt, true);
  const command = (label: string, argv: readonly string[], cwd: string, env = process.env) => retainedCommand(out, label, argv, { cwd, env, deadlineAtMs }, (record) => { commands.push(record); save(); });
  const checked = (label: string, argv: readonly string[], cwd: string, env = process.env): string => { const r = command(label, argv, cwd, env); assert.equal(r.status, 0, `${label}: ${r.stderr.slice(-4000)}`); return r.stdout; };
  try {
    save(); assert.equal(process.platform, "linux"); assert.equal(process.arch, "x64"); assert.equal(process.version, "v24.14.0");
    for (const key of ["RUSTFLAGS", "CARGO_ENCODED_RUSTFLAGS", "RUSTC_WRAPPER"]) assert.equal(process.env[key] ?? "", "", key);
    assert.deepEqual(Object.keys(process.env).filter((key) => key.startsWith("CARGO_PROFILE_RELEASE_")), []);
    receipt.rustc = checked("rustc-version", ["rustc", "-Vv"], root); receipt.cargo = checked("cargo-version", ["cargo", "-V"], root); receipt.cpu = checked("cpu-info", ["lscpu"], root);
    const affinity = firstAllowedCpu(readFileSync("/proc/self/status", "utf8")); receipt.affinity = affinity;
    const observerPath = join(out, "legacy-observer.rs"); writeFileSync(observerPath, OBSERVER, { flag: "wx" });
    const binaries: Partial<Record<Side, string>> = {}, seals: { path: string; sha256: string }[] = [];
    const builds: Record<string, unknown> = {}; receipt.builds = builds;
    for (const side of ["base", "head"] as const) {
      const source = join(root, side), revision = side === "base" ? BASE : HEAD;
      assert.equal(checked(`${side}-revision`, ["git", "rev-parse", "HEAD"], source).trim(), revision);
      assert.equal(checked(`${side}-clean-before`, ["git", "status", "--porcelain=v1", "--untracked-files=all"], source), "");
      const target = join(requiredEnv("RUNNER_TEMP"), `js-string-release-${side}`); assertFreshTarget(target);
      const env = { ...process.env, CARGO_TARGET_DIR: target, CARGO_BUILD_JOBS: "2", CARGO_INCREMENTAL: "0", SOURCE_DATE_EPOCH: "1795532544" };
      const profile = checked(`${side}-release-profile`, ["git", "show", `${revision}:Cargo.toml`], source);
      assert.match(profile, /\[profile\.release\][\s\S]*?\nlto = "fat"\ncodegen-units = 1\n/u);
      const stdout = checked(`${side}-normal-build`, ["cargo", "build", "--locked", "--release", "-p", "vize_l0", "--lib", "--message-format=json-render-diagnostics"], source, env);
      const rows = stdout.split(/\r?\n/u).filter(Boolean).map((line) => object(parseJson(line)));
      const artifact = (name: string): JsonObject => { const matching = rows.filter((row) => row.reason === "compiler-artifact" && object(row.target).name === name && object(row.profile).test === false); assert.equal(matching.length, 1, name); const row = matching[0]; assert(row); return row; };
      const library = artifact("vize_l0"); assert.deepEqual(array(library.features), ["default"]); assert.deepEqual(object(library.target).kind, ["lib"]); assert.equal(library.manifest_path, join(source, "davinci/vize_l0/Cargo.toml")); assert.equal(library.fresh, false); assert.equal(object(library.profile).opt_level, "3"); assert.equal(object(library.profile).debug_assertions, false); assert.equal(object(library.profile).overflow_checks, false); assert.equal(library.executable, null);
      const dependencies = rows.filter((r) => r.reason === "compiler-artifact").map((r) => ({ packageId: string(r.package_id), target: object(r.target), profile: object(r.profile), features: array(r.features).map(string), files: array(r.filenames).map(string).filter((path) => /\.(?:rlib|rmeta|so)$/u.test(path)).map((path) => { const row = { path, sha256: sha256(readFileSync(path)) }; seals.push(row); return row; }) }));
      const dependencySearch = [...new Set(dependencies.flatMap((r) => r.files.map((f) => dirname(f.path))))].sort(); assert(dependencySearch.length > 0);
      const nativeSearch = [...new Set(rows.filter((r) => r.reason === "build-script-executed").flatMap((r) => array(r.linked_paths).map(string)))].sort();
      const rlib = (name: string): string => { const files = array(artifact(name).filenames).map(string).filter((path) => path.endsWith(".rlib")); assert.equal(files.length, 1); const path = files[0]; assert(path); return path; };
      const binary = join(out, `legacy-observer-${side}`);
      checked(`${side}-normal-observer-link`, ["rustc", "--edition=2024", "--crate-name", "legacy_string_observer", "-C", "opt-level=3", "-C", "lto=fat", "-C", "codegen-units=1", "-C", "debug-assertions=off", "-C", "overflow-checks=off", "--error-format=json", "--extern", `vize_l0=${rlib("vize_l0")}`, "--extern", `serde_json=${rlib("serde_json")}`, ...dependencySearch.flatMap((path) => ["-L", `dependency=${path}`]), ...nativeSearch.flatMap((path) => ["-L", path]), observerPath, "-o", binary], source, env);
      const metadata = { path: binary, bytes: readFileSync(binary).byteLength, sha256: sha256(readFileSync(binary)), size: checked(`${side}-elf-size`, ["size", "-A", binary], root), header: checked(`${side}-elf-header`, ["readelf", "-h", binary], root), symbols: checked(`${side}-elf-symbols`, ["nm", "-S", "--size-sort", binary], root) };
      assert.match(metadata.header, /Class:\s+ELF64/u); assert.match(metadata.header, /Machine:\s+Advanced Micro Devices X86-64/u);
      builds[side] = { revision, source, target, library, dependencies, dependencySearch, nativeSearch, observerSha256: sha256(OBSERVER), metadata }; binaries[side] = binary; save();
    }
    if (imageOnly) {
      const baseBinary = binaries.base, headBinary = binaries.head; assert(baseBinary && headBinary);
      // Full ELF bytes include every instruction, layout, read-only/data section and metadata.
      // This is a separate causal source-repair proof, never a winning wall rerun.
      receipt.compiledImageEquality = { ...identicalImages(readFileSync(baseBinary), readFileSync(headBinary)), covers: "entire actual normal release observer image, including executable text and rodata", newTimingProcesses: 0, originalWallGatesUnchanged: true, wholeCliAndNativeAdoptionCredit: false };
      for (const seal of seals) assert.equal(sha256(readFileSync(seal.path)), seal.sha256);
      for (const side of ["base", "head"] as const) assert.equal(checked(`${side}-clean-after`, ["git", "status", "--porcelain=v1", "--untracked-files=all"], join(root, side)), "");
      receipt.outcome = "passed-image-equality"; return;
    }
    for (const plan of processPlan()) {
      const binary = binaries[plan.side]; assert(binary);
      const stdout = checked(plan.label, ["taskset", "-c", String(affinity), binary], root);
      // Raw streams/status are already persisted, including malformed UTF-8 and failures.
      const observed = measurement(stdout); if (results.length) assert.deepEqual(observed.outputs, results[0]?.measurement.outputs);
      results.push({ plan, measurement: observed }); save();
    }
    assert.equal(results.length, 40); const stats = statistics(results); receipt.statistics = stats; save();
    for (const seal of seals) assert.equal(sha256(readFileSync(seal.path)), seal.sha256);
    for (const side of ["base", "head"] as const) assert.equal(checked(`${side}-clean-after`, ["git", "status", "--porcelain=v1", "--untracked-files=all"], join(root, side)), "");
    accept(stats); receipt.outcome = "passed";
  } catch (error: unknown) { receipt.outcome = "failed"; receipt.failure = error instanceof Error ? { message: error.message, stack: error.stack ?? null } : String(error); throw error; }
  finally { save(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
