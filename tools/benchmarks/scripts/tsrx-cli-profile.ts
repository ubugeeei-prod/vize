/** Unmerged whole-CLI diagnostic campaign. Completion is evidence, not a regression waiver. */
import { cacheState, measureCliLanes } from "./tsrx-cli-timing.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { makeTasks } from "./compare-pr-lanes.ts";
import { qualifyCheck } from "./pr-performance-observation-check.ts";
import {
  corpusInventory,
  observationEnvironment,
  runObservation,
  sha256,
  writeJson,
} from "./pr-performance-observation-evidence.ts";

const root = process.cwd(),
  out = join(root, "tsrx-cli-evidence");
const json = (text: string): unknown => JSON.parse(text);
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const array = (value: unknown): value is unknown[] => Array.isArray(value);
const object = (value: unknown): Record<string, unknown> => {
  assert.ok(record(value));
  return value;
};
const stringField = (value: Record<string, unknown>, name: string): string => {
  const field = value[name];
  assert.ok(typeof field === "string", name);
  return field;
};
const build = object(json(readFileSync(join(out, "builds.json"), "utf8")));
const provider = createRequire(join(root, "tests/package.json"));
const vue = dirname(realpathSync(provider.resolve("vue/package.json")));
const backend = realpathSync(join(root, "node_modules/@typescript/typescript-linux-x64/lib/tsc"));
const work = join(process.env.RUNNER_TEMP!, "tsrx-cli-inputs");
assert.ok(!existsSync(work));
mkdirSync(work);
const sfc = join(work, "sfc"),
  tsrx = join(work, "tsrx"),
  noProps = join(work, "no-props");
const generatorEntry = join(
  root,
  ".github/scripts/workflows/pr-performance-observation/generate-identical-public-inputs-and-pin-the-native-runtime.ts",
);
const generated = join(process.env.RUNNER_TEMP!, "pr-performance-inputs");
assert.ok(!existsSync(generated));
execFileSync(process.execPath, [generatorEntry], { cwd: root, env: process.env, stdio: "inherit" });
renameSync(generated, sfc);
const config = object(json(readFileSync(join(sfc, "tsconfig.json"), "utf8")));
object(object(config.compilerOptions).paths).vue = [vue];
writeJson(join(sfc, "tsconfig.json"), config);
mkdirSync(join(sfc, "node_modules"));
symlinkSync(vue, join(sfc, "node_modules/vue"), "dir");
symlinkSync(join(dirname(vue), "@vue"), join(sfc, "node_modules/@vue"), "dir");
mkdirSync(tsrx);
const mount = join(root, "base/tests/_fixtures/tsrx/mount");
const oldModules = readdirSync(mount)
  .filter((name) => name.endsWith(".tsrx"))
  .sort();
assert.equal(oldModules.length, 18);
for (const name of oldModules) cpSync(join(mount, name), join(tsrx, name));
mkdirSync(noProps);
cpSync(join(mount, "../syntax-empty-container.tsrx"), join(noProps, "A.tsrx"));
const inputs = {
  sfc: corpusInventory(sfc),
  tsrx: corpusInventory(tsrx),
  noProps: corpusInventory(noProps),
};
writeJson(join(out, "inputs.json"), inputs);
writeJson(join(out, "runtime.json"), {
  backend: { path: backend, sha256: sha256(backend) },
  vue: { path: vue, packageJsonSha256: sha256(join(vue, "package.json")) },
  driver: sha256(new URL(import.meta.url).pathname),
  timingDriverSha256: sha256(join(root, "tools/benchmarks/scripts/tsrx-cli-timing.ts")),
  generatorEntrySha256: sha256(generatorEntry),
  corpusGeneratorSha256: sha256(join(root, "tools/benchmarks/scripts/generate.mjs")),
});
const binaries: Record<string, string> = {};
for (const side of ["base", "head"]) {
  const receipt = object(object(build.roles)[side]),
    binary = stringField(receipt, "binary");
  assert.equal(sha256(binary), stringField(receipt, "binarySha256"));
  assert.equal(stringField(receipt, "sourceSha"), process.env[side.toUpperCase() + "_SHA"]);
  binaries[side] = binary;
}
const affinityValue = /^Cpus_allowed_list:\s*(.+)$/mu
  .exec(readFileSync("/proc/self/status", "utf8"))?.[1]
  ?.trim();
assert.ok(affinityValue);
const affinity: string = affinityValue;
const cpu = affinity.split(/[,-]/u)[0]!;
const ephemeral = join(work, "invocation");
const environment = (cwd: string, threads: number | "max", warmRoot?: string) => {
  const cacheRoot = warmRoot ?? ephemeral;
  if (!warmRoot) {
    rmSync(cacheRoot, { recursive: true, force: true });
    for (const path of [".vize", "node_modules/.vize", ".vize-cache"])
      rmSync(join(cwd, path), { recursive: true, force: true });
  }
  for (const name of ["tmp", "cache", "canon"])
    mkdirSync(join(cacheRoot, name), { recursive: true });
  return {
    ...observationEnvironment(threads),
    VIZE_CANON_CACHE_ROOT: join(cacheRoot, "canon"),
    TMPDIR: join(cacheRoot, "tmp"),
    XDG_CACHE_HOME: join(cacheRoot, "cache"),
  };
};
function invoke(
  side: string,
  args: string[],
  cwd: string,
  threads: number | "max",
  id: string,
  memory = false,
  warmRoot?: string,
) {
  const env = environment(cwd, threads, warmRoot),
    before = cacheState(env.VIZE_CANON_CACHE_ROOT);
  if (!warmRoot) assert.equal(before.length, 0, "fresh cache must start empty");
  const result = runObservation({
    executable: "/usr/bin/taskset",
    args: ["-c", threads === "max" ? affinity : cpu, binaries[side], ...args],
    cwd,
    env,
    rawDir: join(out, "raw", id),
    timeoutMs: 120_000,
    memory,
  });
  const after = cacheState(env.VIZE_CANON_CACHE_ROOT);
  writeJson(join(out, "raw", id, "cache-state.json"), {
    root: env.VIZE_CANON_CACHE_ROOT,
    before,
    after,
  });
  return { ...result, cache: { before, after } };
}
function outputPacket(side: string, cwd: string, id: string, expected: number) {
  const written = join(work, "build-output");
  rmSync(written, { recursive: true, force: true });
  const run = invoke(
    side,
    [
      "build",
      ".",
      "--format",
      "json",
      "--output",
      written,
      "--threads",
      "1",
      "--continue-on-error",
      ...(cwd === sfc ? [] : ["--no-config"]),
    ],
    cwd,
    1,
    id,
  );
  assert.equal(run.receipt.status, 0, run.stderr);
  const inventory = corpusInventory(written);
  assert.equal(inventory.files.length, expected);
  const packets = inventory.files.map((file) => ({
    path: file.path,
    output: object(json(readFileSync(join(written, file.path), "utf8"))),
  }));
  for (const packet of packets) {
    assert.equal(typeof packet.output.code, "string");
    assert.ok(array(packet.output.errors));
    assert.ok(array(packet.output.warnings));
    assert.equal(packet.output.errors.length, 0);
  }
  writeJson(join(out, `${id}.json`), packets);
  return packets;
}
const parity: Record<string, unknown> = {};
const phase = "before";
for (const [name, cwd, count] of [
  ["sfc", sfc, 1000],
  ["tsrx", tsrx, 18],
  ["no-props", noProps, 1],
] as const) {
  const base = outputPacket("base", cwd, `${phase}-${name}-base`, count);
  const head = outputPacket("head", cwd, `${phase}-${name}-head`, count);
  assert.deepEqual(head, base, `${name} complete build packet changed`);
  parity[name] = { fullPacketsEqual: true, count };
}
for (const threads of [1, "max"] as const) {
  const packets = ["base", "head"].map((side) => {
    const run = invoke(
      side,
      ["lint", ".", "--format", "json"],
      sfc,
      threads,
      `lint-${threads}-${side}`,
    );
    assert.ok(run.receipt.status === 0 || run.receipt.status === 1, run.stderr);
    const packet = json(run.stdout);
    assert.ok(array(packet) && packet.length > 0, "lint packet must be nonempty");
    writeJson(join(out, `lint-${threads}-${side}.json`), packet);
    return { status: run.receipt.status, packet };
  });
  assert.deepEqual(packets[1], packets[0], `lint ${threads} full diagnostics changed`);
  const formatted = ["base", "head"].map((side) => {
    const cwd = join(work, "format-probe");
    rmSync(cwd, { recursive: true, force: true });
    cpSync(sfc, cwd, { recursive: true, verbatimSymlinks: true });
    const run = invoke(
      side,
      ["fmt", "*.vue", "--write"],
      cwd,
      threads,
      `format-${threads}-${side}`,
    );
    assert.equal(run.receipt.status, 0, run.stderr);
    const files = corpusInventory(cwd).files.filter((file) => file.path.endsWith(".vue"));
    assert.equal(files.length, 1000);
    cpSync(cwd, join(out, `formatted-${threads}-${side}`), {
      recursive: true,
      filter: (path) => !path.split("/").includes("node_modules"),
      verbatimSymlinks: true,
    });
    return files;
  });
  assert.deepEqual(formatted[1], formatted[0], `format ${threads} emitted bytes changed`);
}
const lintWitness = join(work, "lint-witness");
mkdirSync(lintWitness);
writeFileSync(join(lintWitness, "Invalid.vue"), '<template><div v-if="[" /></template>\n');
const invalidLint = ["base", "head"].map((side) => {
  const run = invoke(
    side,
    ["lint", ".", "--no-config", "--format", "json"],
    lintWitness,
    1,
    `lint-invalid-${side}`,
  );
  const packet = json(run.stdout);
  assert.ok(array(packet));
  assert.equal(run.receipt.status, 1);
  assert.ok(
    packet.some((value) => {
      const file = object(value);
      return (
        typeof file.errorCount === "number" &&
        file.errorCount > 0 &&
        array(file.messages) &&
        file.messages.length > 0
      );
    }),
  );
  writeJson(join(out, `lint-invalid-${side}.json`), packet);
  return packet;
});
assert.deepEqual(invalidLint[1], invalidLint[0]);
const tasks = makeTasks(sfc, "")
  .filter((task) => task.enabled !== false)
  .map((task) => ({ ...task, cwd: sfc }));
tasks.push({
  id: "tsrx",
  label: "Compile existing TSRX",
  args: ["build", ".", "--format", "stats", "--threads", "1", "--no-config"],
  allowNonZeroExit: false,
  cwd: tsrx,
});
tasks.push({
  id: "no-props",
  label: "Compile existing no-parameter TSRX",
  args: ["build", ".", "--format", "stats", "--threads", "1", "--no-config"],
  allowNonZeroExit: false,
  cwd: noProps,
});
const checkControls: Record<string, unknown> = {};
for (const task of tasks.filter((task) => task.id.startsWith("check"))) {
  const args = [...task.args, "--no-config", "--corsa-path", backend];
  task.args = args;
  const controls = Object.fromEntries(
    ["base", "head"].map(
      (side) =>
        [
          side,
          qualifyCheck({
            binary: binaries[side],
            backend,
            vueDir: vue,
            inputDir: sfc,
            out: join(out, "controls", task.id, side),
            expectedFiles: inputs.sfc.sfcFiles,
            threads: task.threads ?? 1,
            args,
            env: environment(sfc, task.threads ?? 1),
            timeoutMs: 120_000,
          }),
        ] as const,
    ),
  );
  assert.ok(controls.base.qualified && controls.head.qualified, JSON.stringify(controls));
  assert.deepEqual(controls.head.baseline, controls.base.baseline);
  checkControls[task.id] = controls;
}
writeJson(join(out, "check-controls.json"), checkControls);
const lanes = measureCliLanes(tasks, work, out, invoke);
for (const [name, cwd, count] of [
  ["sfc", sfc, 1000],
  ["tsrx", tsrx, 18],
  ["no-props", noProps, 1],
] as const) {
  const base = outputPacket("base", cwd, `after-${name}-base`, count);
  const head = outputPacket("head", cwd, `after-${name}-head`, count);
  assert.deepEqual(head, base);
  assert.deepEqual(base, json(readFileSync(join(out, `before-${name}-base.json`), "utf8")));
  const after = corpusInventory(cwd);
  assert.deepEqual(after.files, inputs[name === "no-props" ? "noProps" : name].files);
}
const report = {
  baseSha: process.env.BASE_SHA,
  headSha: process.env.HEAD_SHA,
  driverSha: process.env.DRIVER_SHA,
  profile: build.profile,
  builds: build.roles,
  affinity,
  singleCpu: cpu,
  inputPackets: parity,
  checkControls,
  lanes,
  scope:
    "normal whole CLI, preserved HOME/toolchain, fresh process; fresh application cache for all lanes plus independent per-side warm check roots; warm OS file cache; exact output and diagnostic packets; no threshold-based acceptance",
};
writeJson(join(out, "report.json"), report);
console.log(
  JSON.stringify(
    Object.fromEntries(
      Object.entries(lanes).map(([id, value]) => [id, value.pairedMedian] as const),
    ),
    null,
    2,
  ),
);
