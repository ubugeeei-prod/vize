/** Unmerged whole-CLI diagnostic campaign. Completion is evidence, not a regression waiver. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { generateCorpus } from "./generate.mjs";
import { makeTasks } from "./compare-pr-lanes.ts";
import { qualifyCheck } from "./pr-performance-observation-check.ts";
import { corpusInventory, observationEnvironment, runObservation, sha256, writeJson } from "./pr-performance-observation-evidence.ts";

const root = process.cwd(), out = join(root, "tsrx-cli-evidence");
const build = JSON.parse(readFileSync(join(out, "builds.json"), "utf8"));
const provider = createRequire(join(root, "tests/package.json"));
const vue = dirname(realpathSync(provider.resolve("vue/package.json")));
const backend = realpathSync(join(root, "node_modules/@typescript/typescript-linux-x64/lib/tsc"));
const work = join(process.env.RUNNER_TEMP!, "tsrx-cli-inputs");
assert.ok(!existsSync(work));
mkdirSync(work);
const sfc = join(work, "sfc"), tsrx = join(work, "tsrx"), noProps = join(work, "no-props");
generateCorpus({ fileCount: 1000, benchDir: sfc, log: null });
const config = JSON.parse(readFileSync(join(sfc, "tsconfig.json"), "utf8"));
config.compilerOptions.paths.vue = [vue];
writeJson(join(sfc, "tsconfig.json"), config);
mkdirSync(join(sfc, "node_modules"));
symlinkSync(vue, join(sfc, "node_modules/vue"), "dir");
symlinkSync(join(dirname(vue), "@vue"), join(sfc, "node_modules/@vue"), "dir");
mkdirSync(tsrx);
const mount = join(root, "base/tests/_fixtures/tsrx/mount");
const oldModules = readdirSync(mount).filter(name => name.endsWith(".tsrx")).sort();
assert.equal(oldModules.length, 18);
for (const name of oldModules) cpSync(join(mount, name), join(tsrx, name));
mkdirSync(noProps);
cpSync(join(mount, "../syntax-empty-container.tsrx"), join(noProps, "A.tsrx"));
const inputs = { sfc: corpusInventory(sfc), tsrx: corpusInventory(tsrx), noProps: corpusInventory(noProps) };
writeJson(join(out, "inputs.json"), inputs);
writeJson(join(out, "runtime.json"), {
  backend: { path: backend, sha256: sha256(backend) },
  vue: { path: vue, packageJsonSha256: sha256(join(vue, "package.json")) },
  driver: sha256(new URL(import.meta.url).pathname),
});
const binaries = Object.fromEntries(["base", "head"].map(side => {
  const receipt = build.roles[side];
  assert.equal(sha256(receipt.binary), receipt.binarySha256);
  assert.equal(receipt.sourceSha, process.env[side.toUpperCase() + "_SHA"]);
  return [side, receipt.binary];
}));
const affinity = execFileSync("python3", ["-c", "import os;print(','.join(map(str,sorted(os.sched_getaffinity(0)))))"], { encoding: "utf8" }).trim();
const cpu = affinity.split(",")[0];
const ephemeral = join(work, "invocation");
function cacheState(directory: string) {
  const files: { path: string; bytes: number; sha256: string; key: string | null }[] = [];
  if (!existsSync(directory)) return files;
  const walk = (cwd: string) => {
    for (const entry of readdirSync(cwd, { withFileTypes: true })) {
      const path = join(cwd, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile() && entry.name.endsWith(".tsbuildinfo")) {
        files.push({ path: path.slice(directory.length + 1), bytes: statSync(path).size,
          sha256: sha256(path), key: entry.name.endsWith(".receipt.tsbuildinfo")
            ? JSON.parse(readFileSync(path, "utf8")).key : null });
      }
    }
  };
  walk(directory);
  return files.sort((a, b) => a.path.localeCompare(b.path));
}
const environment = (cwd: string, threads: number | "max", warmRoot?: string) => {
  const cacheRoot = warmRoot ?? ephemeral;
  if (!warmRoot) {
    rmSync(cacheRoot, { recursive: true, force: true });
    for (const path of [".vize", "node_modules/.vize", ".vize-cache"])
      rmSync(join(cwd, path), { recursive: true, force: true });
  }
  for (const name of ["tmp", "cache", "canon"]) mkdirSync(join(cacheRoot, name), { recursive: true });
  return { ...observationEnvironment(threads), VIZE_CANON_CACHE_ROOT: join(cacheRoot, "canon"),
    TMPDIR: join(cacheRoot, "tmp"), XDG_CACHE_HOME: join(cacheRoot, "cache") };
};
function invoke(side: string, args: string[], cwd: string, threads: number | "max", id: string, memory = false, warmRoot?: string) {
  const env = environment(cwd, threads, warmRoot), before = cacheState(env.VIZE_CANON_CACHE_ROOT);
  if (!warmRoot) assert.equal(before.length, 0, "fresh cache must start empty");
  const result = runObservation({ executable: "/usr/bin/taskset",
    args: ["-c", threads === "max" ? affinity : cpu, binaries[side], ...args],
    cwd, env, rawDir: join(out, "raw", id), timeoutMs: 120_000, memory });
  const after = cacheState(env.VIZE_CANON_CACHE_ROOT);
  writeJson(join(out, "raw", id, "cache-state.json"), { root: env.VIZE_CANON_CACHE_ROOT, before, after });
  return { ...result, cache: { before, after } };
}
function outputPacket(side: string, cwd: string, id: string, expected: number) {
  const written = join(work, "build-output");
  rmSync(written, { recursive: true, force: true });
  const run = invoke(side, ["build", ".", "--format", "json", "--output", written,
    "--threads", "1", "--continue-on-error", ...(cwd === sfc ? [] : ["--no-config"])], cwd, 1, id);
  assert.equal(run.receipt.status, 0, run.stderr);
  const inventory = corpusInventory(written);
  assert.equal(inventory.files.length, expected);
  const packets = inventory.files.map(file => ({ path: file.path,
    output: JSON.parse(readFileSync(join(written, file.path), "utf8")) }));
  for (const packet of packets) {
    assert.equal(typeof packet.output.code, "string");
    assert.ok(Array.isArray(packet.output.errors));
    assert.ok(Array.isArray(packet.output.warnings));
    assert.equal(packet.output.errors.length, 0);
  }
  writeJson(join(out, `${id}.json`), packets);
  return packets;
}
const parity: Record<string, unknown> = {};
for (const phase of ["before"]) {
  for (const [name, cwd, count] of [["sfc", sfc, 1000], ["tsrx", tsrx, 18], ["no-props", noProps, 1]] as const) {
    const base = outputPacket("base", cwd, `${phase}-${name}-base`, count);
    const head = outputPacket("head", cwd, `${phase}-${name}-head`, count);
    assert.deepEqual(head, base, `${name} complete build packet changed`);
    parity[name] = { fullPacketsEqual: true, count };
  }
}
for (const threads of [1, "max"] as const) {
  const packets = ["base", "head"].map(side => {
    const run = invoke(side, ["lint", ".", "--format", "json"], sfc, threads, `lint-${threads}-${side}`);
    assert.ok(run.receipt.status === 0 || run.receipt.status === 1, run.stderr);
    const packet = JSON.parse(run.stdout);
    assert.ok(Array.isArray(packet) && packet.length > 0, "lint packet must be nonempty");
    writeJson(join(out, `lint-${threads}-${side}.json`), packet);
    return { status: run.receipt.status, packet };
  });
  assert.deepEqual(packets[1], packets[0], `lint ${threads} full diagnostics changed`);
  const formatted = ["base", "head"].map(side => {
    const cwd = join(work, "format-probe");
    rmSync(cwd, { recursive: true, force: true });
    cpSync(sfc, cwd, { recursive: true, verbatimSymlinks: true });
    const run = invoke(side, ["fmt", "*.vue", "--write"], cwd, threads, `format-${threads}-${side}`);
    assert.equal(run.receipt.status, 0, run.stderr);
    const files = corpusInventory(cwd).files.filter(file => file.path.endsWith(".vue"));
    assert.equal(files.length, 1000);
    cpSync(cwd, join(out, `formatted-${threads}-${side}`), { recursive: true,
      filter: path => !path.split("/").includes("node_modules"), verbatimSymlinks: true });
    return files;
  });
  assert.deepEqual(formatted[1], formatted[0], `format ${threads} emitted bytes changed`);
}
const lintWitness = join(work, "lint-witness");
mkdirSync(lintWitness);
const { writeFileSync } = await import("node:fs");
writeFileSync(join(lintWitness, "Invalid.vue"), '<template><div v-if="[" /></template>\n');
const invalidLint = ["base", "head"].map(side => {
  const run = invoke(side, ["lint", ".", "--no-config", "--format", "json"], lintWitness, 1, `lint-invalid-${side}`);
  const packet = JSON.parse(run.stdout);
  assert.equal(run.receipt.status, 1);
  assert.ok(packet.some(file => file.errorCount > 0 && file.messages.length > 0));
  writeJson(join(out, `lint-invalid-${side}.json`), packet);
  return packet;
});
assert.deepEqual(invalidLint[1], invalidLint[0]);
const tasks = makeTasks(sfc, "").filter(task => task.enabled !== false).map(task => ({ ...task, cwd: sfc }));
tasks.push({ id: "tsrx", label: "Compile existing TSRX", args: ["build", ".", "--format", "stats", "--threads", "1", "--no-config"], allowNonZeroExit: false, cwd: tsrx });
tasks.push({ id: "no-props", label: "Compile existing no-parameter TSRX", args: ["build", ".", "--format", "stats", "--threads", "1", "--no-config"], allowNonZeroExit: false, cwd: noProps });
const checkControls = {};
for (const task of tasks.filter(task => task.id.startsWith("check"))) {
  const args = [...task.args, "--no-config", "--corsa-path", backend];
  task.args = args;
  const controls = Object.fromEntries(["base", "head"].map(side => [side, qualifyCheck({
    binary: binaries[side], backend, vueDir: vue, inputDir: sfc,
    out: join(out, "controls", task.id, side), expectedFiles: inputs.sfc.sfcFiles,
    threads: task.threads ?? 1, args, env: environment(sfc, task.threads ?? 1), timeoutMs: 120_000,
  })]));
  assert.ok(controls.base.qualified && controls.head.qualified, JSON.stringify(controls));
  assert.deepEqual(controls.head.baseline, controls.base.baseline);
  checkControls[task.id] = controls;
}
writeJson(join(out, "check-controls.json"), checkControls);
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const lanes: Record<string, unknown> = {};
for (const task of tasks) {
  const threads = task.threads ?? 1, block = task.id === "no-props" || task.id === "tsrx" ? 40 : 5;
  const check = task.id.startsWith("check");
  for (const mode of check ? ["fresh", "warm"] : ["fresh"]) {
  for (const control of check ? ["ab", "aa", "hh"] : ["ab", "aa"]) {
    const id = task.id + (mode === "warm" ? "-warm" : "") + (control !== "ab" ? `-${control}` : "");
    const expectedStatus: Record<string, number> = {};
    const call = (label: string, phase: string, pair: number, iteration: number, memory = false) => {
      const side = control === "aa" ? "base" : control === "hh" ? "head" : label;
      const run = invoke(side, task.args, task.cwd, threads,
        `${id}/${phase}-${pair}-${label}-${iteration}`, memory,
        mode === "warm" ? join(work, "warm", id, label) : undefined);
      assert.ok(run.receipt.status === 0 || (task.allowNonZeroExit && run.receipt.status === 1), run.stderr);
      if (phase === "warmup") expectedStatus[label] = run.receipt.status!;
      else assert.equal(run.receipt.status, expectedStatus[label]);
      if (mode === "warm" && phase !== "warmup") {
        const keys = files => files.filter(file => file.key !== null).map(file => [file.path, file.key]);
        assert.ok(run.cache.before.some(file => file.key === null), "warm build info must already exist");
        assert.ok(keys(run.cache.before).length > 0, "warm receipt must already exist");
        assert.deepEqual(keys(run.cache.after), keys(run.cache.before), "warm receipt key changed");
      }
      return run.receipt;
    };
    call("base", "warmup", 0, 0); call("head", "warmup", 0, 0);
    if (mode === "warm") { call("base", "warmup", 0, 1); call("head", "warmup", 0, 1); }
    assert.equal(expectedStatus.base, expectedStatus.head);
    const pairs = [];
    for (let pair = 0; pair < 9; pair++) {
      const order = pair % 2 ? ["head", "base"] : ["base", "head"];
      const values = {};
      for (const side of order) {
        const runs = Array.from({ length: block }, (_, iteration) => call(side, "timing", pair, iteration));
        values[side] = { wallMs: runs.reduce((sum, run) => sum + run.wallMs!, 0), runs };
      }
      pairs.push({ order, ...values, ratio: values.head.wallMs / values.base.wallMs });
    }
    const memory = [];
    for (let pair = 0; pair < 3; pair++) {
      const order = pair % 2 ? ["head", "base"] : ["base", "head"], values = {};
      for (const side of order) values[side] = call(side, "memory", pair, 0, true);
      memory.push({ order, ...values });
    }
    lanes[id] = { label: task.label, threads, args: task.args, cwd: task.cwd, block, mode, control,
      pairedMedian: median(pairs.map(pair => pair.ratio)), pairs, memory };
    writeJson(join(out, "partial-lanes.json"), lanes);
  }
  }
}
for (const [name, cwd, count] of [["sfc", sfc, 1000], ["tsrx", tsrx, 18], ["no-props", noProps, 1]] as const) {
  const base = outputPacket("base", cwd, `after-${name}-base`, count);
  const head = outputPacket("head", cwd, `after-${name}-head`, count);
  assert.deepEqual(head, base);
  assert.deepEqual(base, JSON.parse(readFileSync(join(out, `before-${name}-base.json`), "utf8")));
  const after = corpusInventory(cwd);
  assert.deepEqual(after.files, inputs[name === "no-props" ? "noProps" : name].files);
}
const report = { baseSha: process.env.BASE_SHA, headSha: process.env.HEAD_SHA,
  driverSha: process.env.DRIVER_SHA, profile: build.profile, builds: build.roles,
  affinity, singleCpu: cpu, inputPackets: parity, checkControls, lanes,
  scope: "normal whole CLI, preserved HOME/toolchain, fresh process; fresh application cache for all lanes plus independent per-side warm check roots; warm OS file cache; exact output and diagnostic packets; no threshold-based acceptance" };
writeJson(join(out, "report.json"), report);
console.log(JSON.stringify(Object.fromEntries(Object.entries(lanes).map(([id, value]) => [id, value.pairedMedian])), null, 2));
