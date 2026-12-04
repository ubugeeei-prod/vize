import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, openSync, closeSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { CASE_COUNT, EXAMPLE, MEMORY_PAIRS, OVERLAY, PAIRS, SOURCE_BASE, SOURCE_HEAD, assertCompletePairs, median, parsePeakRss, parseReply, selectExecutable, validateCapture, validateCases, validateMemory, validateObservation } from "./contract.mjs";

const workspace = realpathSync(process.env.GITHUB_WORKSPACE);
const driver = path.join(workspace, "driver");
const evidence = path.join(workspace, "markup-reuse-evidence");
const targetRoot = path.join(realpathSync(process.env.RUNNER_TEMP), `markup-reuse-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}`);
assert(!existsSync(evidence) && !existsSync(targetRoot), "each campaign owns fresh output and target paths");
mkdirSync(evidence);
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const manifest = { schema: 1, purpose: "Exact-source public JSX/TSX/TSRX calls, normal System latency, independent counting-mimalloc allocation windows, isolated process RSS, actual optimized ELF disassembly; report-only", started_at: new Date().toISOString(), commands: [], sources: {}, variants: {}, samples: [], allocations: [], memory: [], captures: [] };
const save = () => writeFileSync(path.join(evidence, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
function git(root, args) {
  const result = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}
function identity(root, sha) {
  assert.match(sha, /^[a-f0-9]{40}$/u);
  assert.equal(git(root, ["rev-parse", "HEAD"]).trim(), sha);
  assert.equal(git(root, ["status", "--porcelain", "--untracked-files=normal"]), "");
  return { sha, tree: git(root, ["rev-parse", "HEAD^{tree}"]).trim() };
}
function physical(root, file) {
  const location = path.join(root, file);
  assert(lstatSync(location).isFile());
  const blob = git(root, ["rev-parse", `HEAD:${file}`]).trim();
  assert.equal(git(root, ["hash-object", "--no-filters", location]).trim(), blob);
  return { file, blob, sha256: sha256(readFileSync(location)) };
}
function elf(file) {
  assert(lstatSync(file).isFile() && !lstatSync(file).isSymbolicLink());
  assert.equal(realpathSync(file), file);
  const bytes = readFileSync(file);
  assert.deepEqual([...bytes.subarray(0, 4)], [127, 69, 76, 70]);
  return { file, bytes: bytes.length, sha256: sha256(bytes) };
}
function execute(label, executable, args, cwd = driver, env = process.env, timeout = 120000) {
  assert.match(label, /^[a-z0-9_-]+$/u);
  const stdoutPath = path.join(evidence, `${label}.stdout`);
  const stderrPath = path.join(evidence, `${label}.stderr`);
  const stdout = openSync(stdoutPath, "wx");
  const stderr = openSync(stderrPath, "wx");
  const started = new Date().toISOString();
  let result;
  try { result = spawnSync(executable, args, { cwd, env, stdio: ["ignore", stdout, stderr], timeout, killSignal: "SIGKILL" }); }
  finally { closeSync(stdout); closeSync(stderr); }
  manifest.commands.push({ label, executable, args, cwd, started_at: started, ended_at: new Date().toISOString(), status: result.status, signal: result.signal, error: result.error?.message, stdout: path.basename(stdoutPath), stderr: path.basename(stderrPath) });
  save();
  assert.ifError(result.error);
  assert.equal(result.signal, null, `${label}: unexpected signal`);
  assert.equal(result.status, 0, `${label}: failed; retained stdout/stderr are authoritative`);
  return { stdout: readFileSync(stdoutPath, "utf8"), stderr: readFileSync(stderrPath, "utf8") };
}
function observer(label, variant, args) {
  const result = execute(label, variant.retained, args, variant.source, { ...process.env, RAYON_NUM_THREADS: "1" });
  assert.equal(result.stderr, "", `${label}: observer emitted unexpected stderr`);
  return parseReply(result.stdout);
}
const harnessFiles = ["main.rs", "markup_reuse_observer/cases.rs", "markup_reuse_observer/probes.rs", "markup_reuse_observer/traffic.rs"];
const harnessOwner = "tools/benchmarks/observers/markup_reuse";
const sourceFiles = ["Cargo.toml", "Cargo.lock", ".cargo/config.toml", "crates/vize_patina/Cargo.toml", "crates/vize_patina/src/linter/engine.rs", "crates/vize_patina/src/linter/engine/jsx.rs", "crates/vize_patina/src/linter/engine/markup.rs", "crates/vize_patina/src/linter/engine/tsrx.rs", "crates/vize_patina/src/linter/engine/tsrx/prepared.rs", "crates/vize_patina/src/markup/batch.rs", "tools/benchmarks/crates/davinci_harness/src/alloc.rs"];
function verifySource(role) {
  const source = manifest.sources[role];
  assert.equal(git(source.root, ["rev-parse", "HEAD"]).trim(), source.sha);
  assert.equal(git(source.root, ["diff", "--name-only"]), "");
  const extra = git(source.root, ["ls-files", "--others", "--exclude-standard"]).trim().split("\n").filter(Boolean).sort();
  assert.deepEqual(extra, [...source.overlay].sort());
  for (const entry of source.files) assert.deepEqual(physical(source.root, entry.file), entry);
  for (const [index, file] of source.overlay.entries()) assert.equal(sha256(readFileSync(path.join(source.root, file))), manifest.harness[index].sha256);
}
try {
  assert.equal(process.env.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.equal(process.env.BASE_SHA, SOURCE_BASE);
  assert.equal(process.env.HEAD_SHA, SOURCE_HEAD);
  assert.equal(process.env.RUSTUP_TOOLCHAIN, "1.100.0");
  assert.equal(process.env.CARGO_INCREMENTAL, "0");
  assert.equal(process.env.CARGO_BUILD_JOBS, "8");
  const forbidden = Object.entries(process.env).filter(([name, value]) => value && (/^CARGO_PROFILE_|^RUSTC/u.test(name) || /^CARGO_TARGET_.+_(RUSTFLAGS|RUSTDOCFLAGS|LINKER|RUNNER)$/u.test(name) || (name.startsWith("CARGO_BUILD_") && name !== "CARGO_BUILD_JOBS") || ["RUSTFLAGS", "RUSTDOCFLAGS", "CARGO_ENCODED_RUSTFLAGS"].includes(name))).map(([name]) => name);
  assert.deepEqual(forbidden, [], "unexpected compiler recipe overrides");
  manifest.driver = identity(driver, process.env.DRIVER_SHA);
  manifest.environment = { platform: process.platform, architecture: process.arch, rustup_toolchain: process.env.RUSTUP_TOOLCHAIN, cargo_build_jobs: process.env.CARGO_BUILD_JOBS, cargo_incremental: process.env.CARGO_INCREMENTAL, rayon_num_threads: "1", profile: "ci-opt inherited release; thin LTO;16 codegen units; no profile/production compiler overrides" };
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  manifest.harness = harnessFiles.map((file) => physical(driver, `${harnessOwner}/${file}`));
  const compiler = execute("rustc-version", "rustc", ["-vV"]);
  assert.match(compiler.stdout, /^release: 1\.100\.0$/mu);
  execute("cargo-version", "cargo", ["-vV"]);
  execute("cpu", "lscpu", []);
  execute("kernel", "uname", ["-a"]);
  execute("objdump-version", "objdump", ["--version"]);
  execute("nm-version", "nm", ["--version"]);
  const cargoHome = process.env.CARGO_HOME || path.join(process.env.HOME, ".cargo");
  assert(!existsSync(path.join(cargoHome, "config")));
  const hostConfig = readFileSync(path.join(cargoHome, "config.toml"), "utf8");
  const lines = hostConfig.split(/\r?\n/u).map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));
  assert.deepEqual(lines, ["gnu", "musl"].flatMap((libc) => [`[target.x86_64-unknown-linux-${libc}]`, 'linker = "clang"', `rustflags = ["-Clink-arg=--ld-path=${path.join(process.env.RUNNER_TEMP, "wild-install/wild")}"]`]));
  manifest.host_cargo_config_sha256 = sha256(hostConfig);
  for (const [role, sha] of [["base", SOURCE_BASE], ["head", SOURCE_HEAD]]) identity(realpathSync(path.join(workspace, role)), sha);
  git(path.join(workspace, "head"), ["merge-base", "--is-ancestor", SOURCE_BASE, SOURCE_HEAD]);
  for (const [role, sha] of [["base", SOURCE_BASE], ["head", SOURCE_HEAD]]) {
    const source = realpathSync(path.join(workspace, role));
    manifest.sources[role] = { ...identity(source, sha), root: source, files: [...sourceFiles, ...(role === "head" ? ["crates/vize_patina/src/markup/batch/storage.rs"] : [])].map((file) => physical(source, file)), overlay: harnessFiles.map((file, index) => index === 0 ? OVERLAY : `crates/vize_patina/examples/${file}`) };
    for (const [index, destination] of manifest.sources[role].overlay.entries()) {
      const target = path.join(source, destination);
      assert(!existsSync(target), "never overwrite source examples");
      mkdirSync(path.dirname(target), { recursive: true });
      copyFileSync(path.join(driver, manifest.harness[index].file), target);
    }
    const target = path.join(targetRoot, role);
    assert(!existsSync(target));
    for (const instrumented of [false, true]) {
      const mode = instrumented ? "instrumented" : "normal";
      const id = `${role}-${mode}`;
      const args = ["rustc", "--locked", "--profile", "ci-opt", "-p", "vize_patina", "--example", EXAMPLE, "--features", "retained-tsrx", "--message-format=json", "--verbose", "--color", "never", "--", "--check-cfg", "cfg(markup_reuse_instrumented)", ...(instrumented ? ["--cfg", "markup_reuse_instrumented"] : [])];
      const built = execute(`build-${id}`, "cargo", args, source, { ...process.env, CARGO_TARGET_DIR: target, RAYON_NUM_THREADS: "1" }, 30 * 60 * 1000);
      const records = built.stdout.trim().split(/\r?\n/u).filter(Boolean).map((line) => JSON.parse(line));
      const artifact = selectExecutable(records, source, target);
      const rustcLines = built.stderr.split(/\r?\n/u).filter((line) => line.includes("--crate-name markup_reuse_observer ") && line.includes("rustc"));
      assert.equal(rustcLines.length, 1);
      const rustc = rustcLines[0];
      assert(rustc.includes("-C opt-level=3") && rustc.includes("-C lto=thin") && rustc.includes("-C codegen-units=16"), "actual example must retain optimized production library recipe");
      assert(!rustc.includes("strip=symbols"), "actual optimized symbols must remain inspectable");
      assert.equal(rustc.includes("--cfg markup_reuse_instrumented"), instrumented);
      const identity = elf(artifact.executable);
      const retained = path.join(evidence, `${id}.elf`);
      copyFileSync(artifact.executable, retained);
      chmodSync(retained, 0o555);
      assert.equal(elf(retained).sha256, identity.sha256);
      const variant = { role, mode, instrumented, source, artifact, rustc_command: rustc, elf: identity, retained };
      manifest.variants[id] = variant;
      execute(`symbols-${id}`, "nm", ["-C", "--defined-only", retained]);
      execute(`disassembly-${id}`, "objdump", ["-d", "-C", retained]);
      execute(`frames-${id}`, "objdump", ["--dwarf=frames", retained]);
      execute(`notes-${id}`, "readelf", ["--notes", retained]);
      verifySource(role);
    }
  }
  const catalog = observer("list-base-normal", manifest.variants["base-normal"], ["list"]);
  const cases = validateCases(catalog);
  manifest.cases = cases;
  assert.equal(cases.length, CASE_COUNT);
  for (const [id, variant] of Object.entries(manifest.variants)) {
    if (id !== "base-normal") assert.deepEqual(observer(`list-${id}`, variant, ["list"]), catalog);
    for (const row of cases) {
      const directory = path.join(evidence, "captures", id, row.id);
      mkdirSync(directory, { recursive: true });
      const reply = validateCapture(observer(`capture-${id}-${row.id}`, variant, ["capture", row.id, directory]), row, variant.instrumented);
      assert.deepEqual(readdirSync(directory).sort(), ["cold.packet", "repeat.packet", "source.txt"]);
      const files = ["source.txt", "cold.packet", "repeat.packet"].map((file) => {
        const location = path.join(directory, file);
        assert(lstatSync(location).isFile() && !lstatSync(location).isSymbolicLink());
        const bytes = readFileSync(location);
        return { file, bytes: bytes.length, sha256: sha256(bytes) };
      });
      assert.equal(files[1].sha256, files[2].sha256);
      const baseline = manifest.captures.find((entry) => entry.case_id === row.id);
      if (baseline) {
        assert.deepEqual(files, baseline.files, `${row.id}: complete source/packet mismatch`);
        assert.deepEqual(reply.route, baseline.route);
        assert.deepEqual(reply.cold, baseline.counts);
      }
      manifest.captures.push({ variant: id, case_id: row.id, files, route: reply.route, counts: reply.cold });
    }
  }
  // Captures and independent route witnesses must all pass before any timing.
  for (const row of cases) {
    for (let pair = 0; pair < PAIRS; pair++) {
      const sample = { case_id: row.id, pair, first: pair % 2 ? "head" : "base" };
      for (const role of pair % 2 ? ["head", "base"] : ["base", "head"]) sample[role] = validateObservation(observer(`timing-${row.id}-${pair}-${role}`, manifest.variants[`${role}-normal`], ["observe", row.id]), row, false);
      manifest.samples.push(sample);
      save();
    }
    for (const role of ["base", "head"]) {
      const reply = validateObservation(observer(`allocation-${row.id}-${role}`, manifest.variants[`${role}-instrumented`], ["observe", row.id]), row, true);
      manifest.allocations.push({ case_id: row.id, role, ...reply });
    }
    for (let pair = 0; pair < MEMORY_PAIRS; pair++)
      for (const role of pair % 2 ? ["head", "base"] : ["base", "head"]) {
        const variant = manifest.variants[`${role}-normal`];
        const label = `memory-${row.id}-${pair}-${role}`;
        const timePath = path.join(evidence, `${label}.time`);
        const result = execute(label, "/usr/bin/time", ["--verbose", "--output", timePath, variant.retained, "memory", row.id], variant.source, { ...process.env, RAYON_NUM_THREADS: "1" });
        assert.equal(result.stderr, "");
        const reply = validateMemory(parseReply(result.stdout), row);
        const capture = manifest.captures.find((entry) => entry.variant === `${role}-normal` && entry.case_id === row.id);
        assert.equal(reply.diagnostic_checksum, capture.counts.total * 16);
        manifest.memory.push({ case_id: row.id, role, pair, peak_rss_bytes: parsePeakRss(readFileSync(timePath, "utf8")), reply });
      }
    save();
  }
  assertCompletePairs(manifest.samples, cases);
  assert.equal(manifest.allocations.length, cases.length * 2);
  assert.equal(manifest.memory.length, cases.length * 2 * MEMORY_PAIRS);
  for (const role of ["base", "head"]) verifySource(role);
  for (const variant of Object.values(manifest.variants)) assert.equal(elf(variant.retained).sha256, variant.elf.sha256);
  assert.deepEqual(identity(driver, process.env.DRIVER_SHA), manifest.driver);
  const rows = cases.map((row) => {
    const samples = manifest.samples.filter((sample) => sample.case_id === row.id);
    const perCall = (sample, role, scope) => sample[role][scope].elapsed_ns / (scope === "warm" ? row.iterations : 1);
    const allocations = Object.fromEntries(manifest.allocations.filter((entry) => entry.case_id === row.id).map((entry) => [entry.role, { cold: entry.cold, warm: entry.warm }]));
    return { ...row, cold: { base_p50_ns: median(samples.map((sample) => perCall(sample, "base", "cold"))), head_p50_ns: median(samples.map((sample) => perCall(sample, "head", "cold"))), median_paired_ratio: median(samples.map((sample) => perCall(sample, "head", "cold") / perCall(sample, "base", "cold"))) }, warm: { base_p50_ns: median(samples.map((sample) => perCall(sample, "base", "warm"))), head_p50_ns: median(samples.map((sample) => perCall(sample, "head", "warm"))), median_paired_ratio: median(samples.map((sample) => perCall(sample, "head", "warm") / perCall(sample, "base", "warm"))) }, allocations, memory: manifest.memory.filter((entry) => entry.case_id === row.id) };
  });
  writeFileSync(path.join(evidence, "report.json"), JSON.stringify({ schema: 1, source_base: SOURCE_BASE, source_head: SOURCE_HEAD, pairs_per_case: PAIRS, report_only: true, rows }, null, 2) + "\n");
  const summary = ["Public markup API source-bound observation", "", `Base ${SOURCE_BASE}; head ${SOURCE_HEAD}; driver ${process.env.DRIVER_SHA}.`, "", `${cases.length} cases; ${cases.length * PAIRS} normal alternating process pairs; ${cases.length * 4} instrumented cold/warm allocation windows; ${manifest.memory.length} isolated RSS observations. All complete capture packets match across both sources and both allocator variants. No timing sample is removed. No automatic performance threshold is applied.`, "", "Cold means the first Linter API call after fixture/registry creation, not process startup. Warm excludes three fixed warmups. Prepared TSRX excludes retained preparation. Primary latency uses the ordinary System library host; separate counting-mimalloc timings remain raw and are not primary latency. Heap counters cover Rust process-global allocations, each one observed cold/warm window. RSS includes process setup and sixteen API calls, and is not PSS. Optimized example ELF symbols, disassembly and unwind frames are retained; actual function frames require source review, and observer ELF size is not shipping binary size.", "", "| Case | Cold base/head ns | Cold ratio | Warm base/head ns | Warm ratio | Cold calls base/head | Cold heap peak base/head |", "|---|---:|---:|---:|---:|---:|---:|", ...rows.map((row) => `| ${row.id} | ${row.cold.base_p50_ns.toFixed(1)}/${row.cold.head_p50_ns.toFixed(1)} | ${row.cold.median_paired_ratio.toFixed(5)} | ${row.warm.base_p50_ns.toFixed(1)}/${row.warm.head_p50_ns.toFixed(1)} | ${row.warm.median_paired_ratio.toFixed(5)} | ${row.allocations.base.cold.calls}/${row.allocations.head.cold.calls} | ${row.allocations.base.cold.peak_bytes_over_start}/${row.allocations.head.cold.peak_bytes_over_start} |`), ""].join("\n");
  writeFileSync(path.join(evidence, "summary.md"), summary);
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, summary, { flag: "a" });
  manifest.validated = true;
} catch (error) {
  manifest.validated = false;
  manifest.failure = error.stack || String(error);
  throw error;
} finally { manifest.finished_at = new Date().toISOString(); save(); }
