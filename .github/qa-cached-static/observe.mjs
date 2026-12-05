import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const out = process.env.CACHED_STATIC_OUT;
const driver = process.env.CACHED_STATIC_DRIVER;
assert(out && driver);
const recipe = JSON.parse(fs.readFileSync(path.join(driver, "recipe.json"), "utf8"));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const write = (name, value) => fs.writeFileSync(path.join(out, name), JSON.stringify(value, null, 2) + "\n");
function command(program, args, options = {}) {
  const result = spawnSync(program, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...options });
  assert.equal(result.status, 0, `${program} ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}
function environment(world) {
  const files = ["Cargo.lock", "Cargo.toml", "rust-toolchain.toml", ".cargo/config.toml", ".config/nextest.toml",
    "crates/vize_atelier_core/src/codegen/children.rs", "crates/vize_atelier_core/src/codegen/node.rs",
    "crates/vize_atelier_dom/tests/l4_recorded_links.rs"];
  const keys = ["RUST_MIN_STACK", "RUSTFLAGS", "CARGO_ENCODED_RUSTFLAGS", "CARGO_INCREMENTAL", "CARGO_TARGET_DIR",
    "RUSTC", "RUSTC_WRAPPER", "RUSTUP_TOOLCHAIN", "VIZE_RUSTC_FRONTEND_JOBS", "VIZE_KACHE", "VIZE_NATIVE_SYNTAX_CAPTURE_DIR",
    "CORSA_PATH", "CORSA_EXECUTABLE", "TSGO_PATH", "TSGO_EXECUTABLE", "TSRS_PATH", "TSRS_EXECUTABLE", "NEXTEST_PROFILE"];
  const providerPath = "target/nextest/full/native-runtime-provider.json";
  const providerBytes = fs.readFileSync(providerPath);
  const provider = JSON.parse(providerBytes);
  assert.equal(provider.selection, "checkout-locked-platform-package");
  assert.equal(provider.sourceSha, recipe[world]);
  assert.equal(provider.package.version, "7.0.2");
  const runtimePath = fs.realpathSync(process.env.CORSA_PATH);
  assert.equal(runtimePath, provider.executable.path);
  const runtimeBytes = fs.readFileSync(runtimePath);
  const runtimeSha256 = hash(runtimeBytes);
  assert.equal(runtimeBytes.length, 24_101_026);
  assert.equal(runtimeSha256, "4f2de678286401759b3fb4475bafe35b8f32b4b3a07d92642bbf37eadc9b34a4");
  assert.equal(provider.executable.bytes, runtimeBytes.length);
  assert.equal(provider.executable.sha256, runtimeSha256);
  assert.deepEqual(provider.executable.version, {args: ["--version"], stdout: "Version 7.0.2\n", stderr: "", exitCode: 0, signal: null});
  fs.copyFileSync(providerPath, path.join(out, `${world}-native-runtime-provider.json`));
  const result = {
    world, source: command("git", ["rev-parse", "HEAD"]), tree: command("git", ["rev-parse", "HEAD^{tree}"]),
    run: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT, runner: process.env.RUNNER_NAME,
    driverCommit: process.env.CACHED_STATIC_WORKFLOW_SHA,
    productCommandGithubSha: process.env.GITHUB_SHA,
    runtimeProvider: { receiptPath: providerPath, receiptSha256: hash(providerBytes), receipt: provider,
      actualCorsaPath: process.env.CORSA_PATH, actualRealpath: runtimePath, actualBytes: runtimeBytes.length, actualSha256: runtimeSha256,
      boundary: "Original per-source provisioner binds receipt.sourceSha and product-command GITHUB_SHA to actual checked-out source. Immutable Actions driver SHA is separate; no operating-system image or binary-internals claim." },
    rustc: command("rustc", ["-Vv"]), cargo: command("cargo", ["--version"]),
    llvmCov: command("cargo", ["llvm-cov", "--version"]), nextest: command("cargo", ["nextest", "--version"]),
    llvmCovEnvironment: command("cargo", ["llvm-cov", "show-env"]),
    rustup: command("rustup", ["show", "active-toolchain"]), cpu: fs.readFileSync("/proc/cpuinfo", "utf8"),
    limits: fs.readFileSync("/proc/self/limits", "utf8"), libc: command("getconf", ["GNU_LIBC_VERSION"]),
    valgrind: command("valgrind", ["--version"]),
    environment: Object.fromEntries(keys.map((key) => [key, process.env[key] ?? null])),
    files: files.map((file) => { const bytes = fs.readFileSync(file); return { path: file, bytes: bytes.length, sha256: hash(bytes) }; }),
    driverFiles: fs.readdirSync(driver).filter((file) => fs.statSync(path.join(driver, file)).isFile()).map((file) => ({ path: file, sha256: hash(fs.readFileSync(path.join(driver, file))) })),
  };
  assert.equal(result.source, recipe[world]);
  assert.equal(result.source, result.productCommandGithubSha);
  assert.equal(result.driverCommit, fs.readFileSync(path.join(driver, "driver-commit.txt"), "utf8").trim());
  assert.match(result.rustc, /^rustc 1\.100\.0 /);
  write(`${world}-environment.json`, result);
}
function retain(world) {
  const rows = fs.readFileSync(path.join(out, world, "cost-build.jsonl"), "utf8").split("\n").filter(Boolean).map(JSON.parse);
  const matches = rows.filter((row) => row.reason === "compiler-artifact" && row.executable && row.target.name === "cached_static_pair_observer_20261206" && row.target.kind.includes("example"));
  assert.equal(matches.length, 1);
  const artifact = matches[0];
  assert.equal(artifact.fresh, false, "observer must be built from this source");
  const source = artifact.target.src_path;
  assert.equal(hash(fs.readFileSync(source)), hash(fs.readFileSync(path.join(driver, "observer.rs"))));
  const binary = path.join(process.env.RUNNER_TEMP, "cached-static-binaries", world);
  fs.copyFileSync(artifact.executable, binary);
  fs.chmodSync(binary, 0o755);
  write(`${world}-cost-build-receipt.json`, {
    source: command("git", ["rev-parse", "HEAD"]), profile: recipe.costProfile,
    rustflags: recipe.costRustflags, sourceDateEpoch: recipe.costSourceDateEpoch,
    observerSha256: hash(fs.readFileSync(source)), cargoArtifact: artifact,
    binaryPath: binary, binarySha256: hash(fs.readFileSync(binary)),
    scope: "Cargo producer path, source and file digest only; no binary internals or frames examined",
  });
}
function full() {
  const dir = path.join(out, "full-after");
  const execution = Number(fs.readFileSync(path.join(dir, "coverage.exit"), "utf8"));
  const verifyNonempty = Number(fs.readFileSync(path.join(dir, "threshold.exit"), "utf8"));
  // Record primary task/JUnit outcomes even when a failed task emits no summary.
  const summaryPath = path.join(dir, "source-summary.json");
  const summaryPresent = fs.existsSync(summaryPath);
  const result = { source: recipe.after, command: recipe.fullAfterTask,
    driverCommit: process.env.CACHED_STATIC_WORKFLOW_SHA,
    commandExit: execution, verifyNonemptyExit: verifyNonempty, summaryPresent, totals: null,
    gate: "Original vp task includes --min-lines 70 --min-functions 70 --min-regions 70; final shell verifies nonempty file only" };
  write("full-after-result.json", result);
  const junit = spawnSync("python3", [path.join(driver, "full-junit.py"), dir], {encoding: "utf8"});
  fs.writeFileSync(path.join(dir, "junit-check.stdout"), junit.stdout ?? "");
  fs.writeFileSync(path.join(dir, "junit-check.stderr"), junit.stderr ?? "");
  result.junitCheckExit = junit.status;
  const junitPath = path.join(dir, "full-junit-result.json");
  result.junit = fs.existsSync(junitPath) ? JSON.parse(fs.readFileSync(junitPath, "utf8")).map(({ completeCases, ...row }) => row) : null;
  write("full-after-result.json", result);
  assert.equal(execution, 0, "original full coverage task failed");
  assert.equal(junit.status, 0, "actual full JUnit failed");
  assert.equal(verifyNonempty, 0);
  assert(summaryPresent, "successful full coverage task must emit its actual summary");
  const totals = JSON.parse(fs.readFileSync(summaryPath, "utf8")).data[0].totals;
  result.totals = Object.fromEntries(["lines", "functions", "regions"].map((key) => [key, totals[key]]));
  write("full-after-result.json", result);
  for (const key of ["lines", "functions", "regions"]) assert(totals[key].percent >= 70, key);
}
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
async function measure() {
  const { parseCallgrind, GUEST_ENVIRONMENT, validateAllocatorSetup } = await import(pathToFileURL(path.resolve("tools/benchmarks/scripts/instruction-counts-lib.mjs")));
  assert.equal(command("valgrind", ["--version"]), "valgrind-3.22.0");
  const builds = ["before", "after"].map((world) => JSON.parse(fs.readFileSync(path.join(out, `${world}-cost-build-receipt.json`), "utf8")));
  assert.equal(builds[0].source, recipe.before); assert.equal(builds[1].source, recipe.after);
  assert.equal(builds[0].observerSha256, builds[1].observerSha256);
  assert.notEqual(builds[0].binarySha256, builds[1].binarySha256);
  const raw = path.join(out, "cost-raw"); fs.mkdirSync(raw);
  const probe = path.join(process.env.RUNNER_TEMP, "cached-static-binaries", "probe");
  const rows = []; const representative = new Map(); const summaries = [];
  function execute(world, cohort, kind, index) {
    const { depth, siblings, map, iterations, id } = cohort;
    const prefix = `${id}-${kind}-${index}-${world}`;
    const binary = path.join(process.env.RUNNER_TEMP, "cached-static-binaries", world);
    if (fs.existsSync(probe)) fs.unlinkSync(probe);
    fs.symlinkSync(binary, probe);
    const instruction = kind === "instructions";
    const countsPrefix = path.join(raw, `${prefix}.callgrind`);
    const timeFile = path.join(raw, `${prefix}.time`);
    const args = [String(depth), String(siblings), String(map), String(instruction ? 1 : iterations)];
    const program = instruction ? "/usr/bin/valgrind" : "/usr/bin/time";
    const argv = instruction
      ? ["--tool=callgrind", "--instr-atstart=no", "--cache-sim=no", "--branch-sim=no", `--callgrind-out-file=${countsPrefix}`, "--error-exitcode=97", probe, ...args]
      : ["-f", "%e %U %S %M", "-o", timeFile, probe, ...args];
    const env = { ...GUEST_ENVIRONMENT };
    if (!instruction) delete env.VIZE_INSTRUCTION_COUNTS;
    const start = process.hrtime.bigint();
    const child = spawnSync(program, argv, { env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 180_000 });
    const processWallNs = Number(process.hrtime.bigint() - start);
    fs.writeFileSync(path.join(raw, `${prefix}.stdout`), child.stdout ?? "");
    fs.writeFileSync(path.join(raw, `${prefix}.stderr`), child.stderr ?? "");
    const row = { world, id, kind, index, program, argv, exit: child.status, processWallNs, stdoutSha256: hash(child.stdout ?? ""), stderrSha256: hash(child.stderr ?? "") };
    rows.push(row); write("cost-rows.json", rows);
    assert.equal(child.status, 0, `${prefix}: ${child.stderr}`);
    const value = JSON.parse(child.stdout);
    assert.equal(value.id, id);
    assert.equal(value.iterations, instruction ? 1 : iterations);
    assert.equal(value.input_bytes, Buffer.byteLength(value.input));
    assert.equal(value.output.diagnostics.length, 0);
    assert.equal(value.map, map);
    assert.equal(value.output.map === null, !map);
    assert.equal(value.output.code.split('"span"').length - 1, siblings * depth);
    assert.equal(value.output.code.split("_cache[").length - 1, 2);
    assert.equal(value.output.code.split("[...(_cache[").length - 1, siblings === 2 ? 1 : 0);
    assert(Number.isSafeInteger(value.allocation_calls) && value.allocation_calls > 0);
    const identity = { id, input: value.input, input_bytes: value.input_bytes, output: value.output };
    if (!representative.has(id)) {
      representative.set(id, identity);
      write(`output-${id}.json`, identity);
    }
    assert.deepEqual(identity, representative.get(id), `${prefix}: whole output/input drift`);
    Object.assign(row, { identitySha256: hash(JSON.stringify(identity)), inputSha256: hash(value.input),
      emitterNsPerIteration: instruction ? null : value.emitter_ns / iterations,
      allocationCalls: value.allocation_calls, allocationPeakOverStart: value.allocation_peak_over_start });
    if (instruction) {
      validateAllocatorSetup(child.stderr);
      const files = fs.readdirSync(raw).filter((file) => file === path.basename(countsPrefix) || (file.startsWith(path.basename(countsPrefix) + ".") && /\.\d+$/.test(file)));
      const dumps = files.map((file) => parseCallgrind(fs.readFileSync(path.join(raw, file), "utf8"))).filter(Boolean);
      assert.equal(dumps.length, 1, "one real Callgrind window");
      assert.equal(dumps[0].bench_id, id);
      assert(Number.isSafeInteger(dumps[0].instructions) && dumps[0].instructions > 0, "positive real instruction window");
      row.instructions = dumps[0].instructions;
      row.callgrindFiles = files;
    } else {
      const [elapsed, user, system, rss] = fs.readFileSync(timeFile, "utf8").trim().split(/\s+/).map(Number);
      assert([elapsed, user, system, rss].every(Number.isFinite));
      Object.assign(row, { elapsedSeconds: elapsed, userSeconds: user, systemSeconds: system, cpuSeconds: user + system, maxRssBytes: rss * 1024 });
    }
    write("cost-rows.json", rows);
  }
  for (const depth of recipe.costDepths) for (const siblings of recipe.costSiblings) for (const map of recipe.costMaps) {
    const cohort = { depth, siblings, map, iterations: recipe.batchIterations[String(depth)], id: `cached_static_d${depth}_s${siblings}_map${map}` };
    for (const [kind, count] of [["warmup", recipe.warmupPairs], ["timed", recipe.timedPairs], ["rss", recipe.separateRssPairs], ["instructions", recipe.instructionPairs]]) {
      for (let index = 0; index < count; index++) for (const world of index % 2 ? ["after", "before"] : ["before", "after"]) execute(world, cohort, kind, index);
    }
    const sides = Object.fromEntries(["before", "after"].map((world) => {
      const select = (kind) => rows.filter((row) => row.id === cohort.id && row.world === world && row.kind === kind);
      const timed = select("timed"); const rss = select("rss"); const instructions = select("instructions");
      assert.equal(timed.length, 9); assert.equal(rss.length, 5); assert.equal(instructions.length, 3);
      return [world, { emitterNsMedian: median(timed.map((row) => row.emitterNsPerIteration)), processWallNsMedian: median(timed.map((row) => row.processWallNs)), processCpuSecondsMedian: median(timed.map((row) => row.cpuSeconds)), rssBytesMedian: median(rss.map((row) => row.maxRssBytes)), instructions: instructions.map((row) => row.instructions), allocationCalls: timed.map((row) => row.allocationCalls), allocationPeakOverStart: timed.map((row) => row.allocationPeakOverStart) }];
    }));
    const ratios = rows.filter((row) => row.id === cohort.id && row.world === "after" && row.kind === "timed").map((after) => {
      const before = rows.find((row) => row.id === after.id && row.world === "before" && row.kind === "timed" && row.index === after.index);
      return after.emitterNsPerIteration / before.emitterNsPerIteration;
    });
    summaries.push({ ...cohort, ...sides, outputIdentitySha256: hash(JSON.stringify(representative.get(cohort.id))), pairedEmitterRatioMedian: median(ratios), emitterNsMedianDelta: sides.after.emitterNsMedian - sides.before.emitterNsMedian });
    write("cost-summary.json", { recipe, scope: recipe.scope, cohorts: summaries });
    console.log(JSON.stringify(summaries.at(-1)));
  }
  assert.equal(summaries.length, 12);
}
try {
  const [mode, world] = process.argv.slice(2);
  if (mode === "environment") environment(world);
  else if (mode === "retain") retain(world);
  else if (mode === "junit") command("python3", [path.join(driver, "junit.py"), path.join(out, world), world]);
  else if (mode === "measure") await measure();
  else if (mode === "full") full();
  else throw new Error("unknown observer mode");
} catch (error) {
  write("observer-failure.json", { message: error.message, stack: error.stack });
  throw error;
}
