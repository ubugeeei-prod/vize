/** Diagnostic compiled-function census, not a product latency benchmark. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
assert(process.env.RUNNER_TEMP);
const out = join(process.env.RUNNER_TEMP, "xray-cli-census");
mkdirSync(out);
const work = join(out, "work");
mkdirSync(work);
const fixture = join(work, "ProfileCard.vue");
const output = join(work, "output");
const source = `<script setup lang="ts">\nconst props = defineProps<{ name: string; count: number }>();\nconst emit = defineEmits<{ change: [value: number] }>();\nconst doubled = props.count * 2;\n</script>\n<template><button type="button" class="profile-button" @click="emit('change', props.count)">{{ props.name.toUpperCase() }} {{ doubled }}</button></template>\n<style scoped>.profile-button { color: red; }</style>\n`;
const hash = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const sha = (file: string) => hash(readFileSync(file));
const save = (name: string, value: unknown) =>
  writeFileSync(join(out, name), JSON.stringify(value, null, 2));
const timeFormat =
  '{"userSeconds":%U,"systemSeconds":%S,"maxRssKiB":%M,"minorFaults":%R,"majorFaults":%F,"voluntaryContextSwitches":%w,"involuntaryContextSwitches":%c,"inputBlocks":%I,"outputBlocks":%O}';

function run(label: string, argv: string[], env = process.env, seconds = 120, cwd = root) {
  const usage = join(out, `${label}.rusage.json`);
  const started = process.hrtime.bigint();
  const result = spawnSync(
    "/usr/bin/timeout",
    [
      "--signal=TERM",
      "--kill-after=10s",
      `${seconds}s`,
      "/usr/bin/time",
      "-f",
      timeFormat,
      "-o",
      usage,
      ...argv,
    ],
    {
      env: { ...env, LC_ALL: "C", NO_COLOR: "1" },
      cwd,
      timeout: (seconds + 15) * 1000,
      maxBuffer: 512 * 1024 * 1024,
    },
  );
  const stdout = result.stdout ?? Buffer.alloc(0);
  const stderr = result.stderr ?? Buffer.alloc(0);
  writeFileSync(join(out, `${label}.stdout`), stdout);
  writeFileSync(join(out, `${label}.stderr`), stderr);
  const receipt = {
    argv,
    status: result.status,
    signal: result.signal,
    wallNs: String(process.hrtime.bigint() - started),
  };
  save(`${label}.process.json`, receipt);
  assert.ifError(result.error);
  assert.equal(result.status, 0, `${label}: ${stderr.toString().slice(-6000)}`);
  const complete = { ...receipt, usage: JSON.parse(readFileSync(usage, "utf8")) as unknown };
  save(`${label}.process.json`, complete);
  return { stdout, receipt: complete };
}

const published = "3690136bed9c23dc13728ebdda4a67e16190dff7";
run("source-product-parity", [
  "git",
  "diff",
  "--exit-code",
  published,
  "HEAD",
  "--",
  "crates",
  "davinci",
  "npm",
  "tests",
  "Cargo.toml",
  "Cargo.lock",
  "rust-toolchain.toml",
  ".cargo",
]);
assert.equal(run("source-clean", ["git", "status", "--porcelain"]).stdout.length, 0);
const calibration = JSON.parse(
  readFileSync(join(process.env.RUNNER_TEMP, "xray-runtime-calibration/receipt.json"), "utf8"),
);
assert.equal(calibration.records.length, 9);
for (const row of calibration.records)
  for (const counter of Object.values(row.counts))
    assert.deepEqual(
      counter,
      row.mode === "enabled" ? { "function-enter": 10000, "function-exit": 10000 } : {},
    );
const identity = {
  sourceSha: run("source", ["git", "rev-parse", "HEAD"]).stdout.toString().trim(),
  publishedProduct: published,
  sourceFileSha256: hash(source),
  calibration,
  ldd: run("libc-version", ["ldd", "--version"]).stdout.toString(),
  strace: run("strace-version", ["strace", "--version"]).stdout.toString(),
};
save("identity.json", identity);
writeFileSync(join(out, "input.vue"), source);
const buildArgs = [
  "cargo",
  "build",
  "--locked",
  "--profile",
  "ci-opt",
  "--target",
  "x86_64-unknown-linux-gnu",
  "-p",
  "vize",
  "--config",
  'profile.ci-opt.package.vize.strip="none"',
  "--config",
  'profile.ci-opt.debug="line-tables-only"',
  "--config",
  "profile.ci-opt.codegen-units=16",
  "--config",
  'profile.ci-opt.lto="thin"',
];
const flags = "-C force-frame-pointers=yes -C linker=clang-18 -C link-arg=-fuse-ld=lld-18";
const buildEnv = {
  ...process.env,
  VIZE_RELEASE_BUILD: "1",
  VIZE_RELEASE_VERSION: "0.844.0",
  RUSTFLAGS: flags,
};
delete buildEnv.CARGO_ENCODED_RUSTFLAGS;
delete buildEnv.RUSTC_BOOTSTRAP;
const built = join(root, "target/x86_64-unknown-linux-gnu/ci-opt/vize");
const plain = join(out, "plain-vize");
const traced = join(out, "instrumented-vize");
run("build-plain", buildArgs, buildEnv, 1200);
copyFileSync(built, plain);
chmodSync(plain, 0o755);
assert.equal(run("plain-version", [plain, "--version"]).stdout.toString().trim(), "vize 0.844.0");
run(
  "build-instrumented",
  buildArgs,
  {
    ...buildEnv,
    RUSTC_BOOTSTRAP: "1",
    RUSTFLAGS: `${flags} -Zinstrument-xray=always -C link-arg=-fxray-instrument`,
  },
  1200,
);
copyFileSync(built, traced);
chmodSync(traced, 0o755);
run("linked-libraries", ["ldd", traced]);
const mapOutput = run("instrumentation-map", ["llvm-xray-18", "extract", "--symbolize", traced]);
const map = parseYaml(mapOutput.stdout.toString()) as Array<Record<string, unknown>>;
assert(Array.isArray(map) && map.length > 1000);
const functions = new Map<
  number,
  { id: number; name: string; address: unknown; kinds: string[] }
>();
for (const row of map) {
  assert.equal(row["always-instrument"], true);
  assert(typeof row.id === "number" && Number.isSafeInteger(row.id) && row.id > 0);
  assert.equal(typeof row["function-name"], "string");
  const existing = functions.get(row.id);
  if (existing) existing.kinds.push(String(row.kind));
  else
    functions.set(row.id, {
      id: row.id,
      name: String(row["function-name"]),
      address: row.function,
      kinds: [String(row.kind)],
    });
}
save("compiled-functions.json", [...functions.values()]);
const lanes = [
  {
    name: "build",
    args: ["build", "--no-config", "--threads", "1", "--output", output, fixture],
    order: ["plain", "disabled", "enabled"],
  },
  {
    name: "lint",
    args: ["lint", "--no-config", "--format", "json", fixture],
    order: ["enabled", "disabled", "plain"],
  },
  {
    name: "fmt",
    args: ["fmt", "--no-config", "--write", fixture],
    order: ["disabled", "plain", "enabled"],
  },
];
const reset = () => {
  writeFileSync(fixture, source);
  rmSync(output, { recursive: true, force: true });
};
function semantic(lane: string, stdout: Buffer, label: string): unknown {
  if (lane === "build") {
    const files = readdirSync(output).sort();
    assert.deepEqual(files, ["ProfileCard.js"]);
    const bytes = readFileSync(join(output, files[0]!));
    assert(bytes.length > 100 && bytes.includes("profile-button"));
    writeFileSync(join(out, `${label}-output.js`), bytes);
    return { file: "ProfileCard.js", bytes: bytes.length, sha256: hash(bytes) };
  }
  if (lane === "lint") {
    const packet = JSON.parse(stdout.toString());
    assert.equal(packet.length, 1);
    assert.equal(packet[0].errorCount, 0);
    assert.equal(packet[0].warningCount, 1);
    assert.equal(packet[0].messages.length, 1);
    assert.equal(packet[0].messages[0].ruleId, "script/define-props-destructuring");
    return packet;
  }
  const bytes = readFileSync(fixture);
  assert(!bytes.equals(Buffer.from(source)) && bytes.includes("defineProps"));
  writeFileSync(join(out, `${label}-formatted.vue`), bytes);
  return { bytes: bytes.length, sha256: hash(bytes) };
}
const records: Array<Record<string, unknown>> = [];
const observed = new Map<number, Record<string, number>>();
for (const lane of lanes) {
  const semantics: Record<string, unknown> = {};
  for (const mode of lane.order) {
    reset();
    const label = `${lane.name}-${mode}`;
    const directory = join(out, label);
    mkdirSync(directory);
    const env = { ...process.env, RAYON_NUM_THREADS: "1" };
    for (const key of Object.keys(env)) if (key.startsWith("XRAY_")) delete env[key];
    if (mode !== "plain") {
      env.XRAY_OPTIONS = `patch_premain=${mode === "enabled"} xray_mode=xray-basic xray_logfile_base=${directory}/trace.`;
      env.XRAY_BASIC_OPTIONS = "func_duration_threshold_us=0";
    }
    const result = run(
      label,
      [
        "/usr/bin/prlimit",
        "--fsize=134217728:134217728",
        "--",
        mode === "plain" ? plain : traced,
        ...lane.args,
      ],
      env,
      120,
      work,
    );
    semantics[mode] = semantic(lane.name, result.stdout, label);
    const counts = new Map<number, Record<string, number>>();
    const threads = new Set<unknown>();
    const traces = readdirSync(directory)
      .filter((name) => name.startsWith("trace."))
      .sort()
      .map((name) => join(directory, name));
    for (const [index, file] of traces.entries()) {
      if (statSync(file).size === 32) {
        assert.equal(mode, "disabled");
        assert(
          readFileSync(file)
            .subarray(0, 4)
            .equals(Buffer.from([3, 0, 0, 0])),
        );
        continue;
      }
      assert.equal(mode, "enabled");
      const decoded = run(`${label}-decode-${index}`, [
        "llvm-xray-18",
        "convert",
        "-f",
        "yaml",
        "--symbolize",
        `--instr_map=${traced}`,
        file,
      ]);
      const packet = parseYaml(decoded.stdout.toString()) as {
        records: Array<Record<string, unknown>>;
      };
      assert(Array.isArray(packet.records) && packet.records.length > 0);
      for (const event of packet.records) {
        const id = event["func-id"];
        assert(typeof id === "number" && functions.has(id));
        const kind = String(event.kind);
        assert(["function-enter", "function-exit", "function-tail-exit"].includes(kind), kind);
        threads.add(event.thread);
        for (const set of [counts, observed]) {
          const counter = set.get(id) ?? {};
          counter[kind] = (counter[kind] ?? 0) + 1;
          set.set(id, counter);
        }
      }
    }
    if (mode === "enabled") assert(counts.size > 0);
    else assert.equal(counts.size, 0);
    const countRows = [...counts].map(([id, count]) => ({ id, ...count }));
    save(`${label}-function-counts.json`, countRows);
    records.push({
      lane: lane.name,
      mode,
      process: result.receipt,
      semantic: semantics[mode],
      observedFunctions: counts.size,
      threadIds: [...threads],
      traces: traces.map((file) => ({
        name: relative(out, file),
        bytes: statSync(file).size,
        sha256: sha(file),
      })),
    });
    save("progress.json", records);
  }
  assert.deepEqual(semantics.disabled, semantics.plain, lane.name);
  assert.deepEqual(semantics.enabled, semantics.plain, lane.name);
  reset();
  const strace = run(
    `${lane.name}-strace`,
    ["strace", "-f", "-c", "-o", join(out, `${lane.name}.strace`), plain, ...lane.args],
    { ...process.env, RAYON_NUM_THREADS: "1" },
    120,
    work,
  );
  assert.deepEqual(semantic(lane.name, strace.stdout, `${lane.name}-strace`), semantics.plain);
}
save(
  "function-census.json",
  [...functions.values()].map((fn) => ({
    ...fn,
    observed: observed.has(fn.id),
    counts: observed.get(fn.id) ?? {},
  })),
);
const receipt = {
  identity,
  plainImageSha256: sha(plain),
  instrumentedImageSha256: sha(traced),
  buildArgs,
  normalRustFlags: flags,
  instrumentedRustFlags: `${flags} -Zinstrument-xray=always -C link-arg=-fxray-instrument`,
  compiledInstrumentableFunctions: functions.size,
  observedFunctions: observed.size,
  unobservedFunctions: functions.size - observed.size,
  records,
  scope:
    "Same published0.844 product source, diagnostic ci-opt thin-LTO16 ELF on Blacksmith Ubuntu24, not shipping binary timings. One controlled SFC and three CLI paths; no all-source-function coverage or end-to-end speedup claim. Inlining, dead code, other target/feature builds and prebuilt stdlib/libc are outside the census. Zero-hit functions remain explicit. XRay cycle-frequency and function durations are unqualified; GNU time and strace observations include their diagnostic overhead and are not a performance ranking.",
};
save("receipt.json", receipt);
console.log(
  JSON.stringify({
    compiledInstrumentableFunctions: functions.size,
    observedFunctions: observed.size,
    semanticCases: records.length,
    receipt: join(out, "receipt.json"),
  }),
);
