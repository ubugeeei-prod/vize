import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import { createRequire } from "node:module";
import { availableParallelism } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  lintSfcFiles,
  sfcLintWorkerEnvironment,
} from "../../../../npm/ui/scripts/source-quality/lint-sfc.ts";

import { freezeBuild, prepareBuild } from "./custody.ts";

const root = process.cwd();
const script = fileURLToPath(import.meta.url);
const home = path.dirname(script);
const native = path.join(root, "npm/native");
const runtime = path.join(
  root,
  "node_modules/@typescript",
  `typescript-${process.platform}-${process.arch}`,
  "lib/tsc",
);
const hash = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const write = (file: string, value: unknown) =>
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx" });
const text = (command: string, args: string[]) =>
  execFileSync(command, args, { encoding: "utf8" }).trim();

type Packet = {
  filename: string;
  errorCount: number;
  warningCount: number;
  diagnostics: { rule: string }[];
};
type Row = { packet: Packet; milliseconds: number; shard: number };

function outputDirectory() {
  return path.join(
    process.env.RUNNER_TEMP!,
    `patina-concurrency-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}`,
  );
}

if (process.argv[2] === "--prepare") {
  const source = prepareBuild(root, outputDirectory());
  assert.equal(source.head, process.env.SOURCE_SHA);
} else if (process.argv[2] === "--worker") {
  const [index, total] = [Number(process.argv[3]), Number(process.argv[4])];
  const target = process.argv[5]!;
  const { lintPatinaSfc } = createRequire(import.meta.url)(path.join(native, "index.js"));
  const rows: Row[] = [];
  await lintSfcFiles(
    (source, options) => {
      const started = performance.now();
      const packet = lintPatinaSfc(source, {
        ...options,
        customEventNameCasing: "camelCase",
        corsaPath: runtime,
      }) as Packet;
      rows.push({ packet, milliseconds: performance.now() - started, shard: index });
      return packet;
    },
    "npm/ui/src",
    { index, total },
  );
  write(target, rows);
} else if (process.argv[2] === "--corpus") {
  const mode = process.argv[3]!;
  const target = process.argv[4]!;
  const workers = await Promise.all(
    Array.from({ length: 8 }, async (_, index) => {
      const destination = `${target}.worker-${index}.json`;
      const env =
        mode === "candidate"
          ? sfcLintWorkerEnvironment(process.env, index, 8, availableParallelism())
          : { ...process.env, VIZE_UI_SFC_LINT_SHARD: `${index}/8` };
      const child = spawn(process.execPath, [script, "--worker", String(index), "8", destination], {
        env,
        stdio: "inherit",
      });
      const [status] = await once(child, "exit");
      assert.equal(status, 0, `${mode} worker ${index}`);
      return JSON.parse(fs.readFileSync(destination, "utf8")) as Row[];
    }),
  );
  write(
    target,
    workers.flat().sort((a, b) => a.packet.filename.localeCompare(b.packet.filename)),
  );
} else if (process.argv[2] === "--adversarial") {
  const fixture = process.argv[3]!;
  const target = process.argv[4]!;
  fs.rmSync(fixture, { recursive: true, force: true });
  fs.mkdirSync(path.join(fixture, "src"), { recursive: true });
  fs.writeFileSync(path.join(fixture, "package.json"), "{}");
  const config = path.join(fixture, "tsconfig.json");
  const validConfig = JSON.stringify({
    compilerOptions: { strict: true, target: "ES2022" },
    include: ["src"],
  });
  fs.writeFileSync(config, validConfig);
  const { lintPatinaSfc } = createRequire(import.meta.url)(path.join(native, "index.js"));
  const policy = {
    preset: "opinionated",
    typeAware: true,
    includeFixes: true,
    corsaPath: runtime,
    enabledRules: ["type/no-floating-promises"],
  };
  const file = path.join(fixture, "src/Probe.vue");
  const floating =
    '<script setup lang="ts">Promise.resolve(1);</script><template><div /></template>';
  const imported =
    '<script setup lang="ts">import { task } from "./task"; task();</script><template><div /></template>';
  const rows: { name: string; packet: Packet }[] = [];
  function lint(name: string, source = floating, filename = file, options = policy) {
    const packet = lintPatinaSfc(source, { ...options, filename }) as Packet;
    rows.push({ name, packet });
    return packet;
  }
  assert.equal(lint("cold").diagnostics.length, 1);
  assert.equal(lint("repeat").diagnostics.length, 1);
  assert.equal(
    lint("source-edit", floating.replace("Promise.resolve", "void Promise.resolve")).diagnostics
      .length,
    0,
  );
  fs.writeFileSync(
    path.join(fixture, "src/task.ts"),
    "export function task(): Promise<void> { return Promise.resolve(); }",
  );
  assert.equal(lint("dependency-promise", imported).diagnostics.length, 1);
  fs.writeFileSync(path.join(fixture, "src/task.ts"), "export function task(): void {}");
  assert.equal(lint("dependency-edit-unchanged-source", imported).diagnostics.length, 0);
  fs.writeFileSync(config, '{"extends":"./missing.json"}');
  for (const [name, file] of [
    ["bad-config-A", "A.vue"],
    ["bad-config-B", "B.vue"],
    ["bad-config-A-repeat", "A.vue"],
  ]) {
    assert.equal(
      lint(name!, floating, path.join(fixture, `src/${file}`)).diagnostics[0]!.rule,
      "type/project-configuration",
    );
  }
  fs.writeFileSync(config, validConfig);
  assert.equal(lint("repaired-config").diagnostics.length, 1);
  const unavailable = { ...policy, corsaPath: path.join(fixture, "missing-runtime") };
  for (const name of ["missing-runtime", "missing-runtime-repeat"])
    assert.equal(
      lint(name, floating, file, unavailable).diagnostics[0]!.rule,
      "type/corsa-runtime",
    );
  assert.equal(lint("runtime-recovered").diagnostics.length, 1);
  const nested = path.join(fixture, "nested");
  fs.mkdirSync(nested);
  fs.writeFileSync(path.join(nested, "package.json"), "{}");
  fs.writeFileSync(
    path.join(nested, "tsconfig.json"),
    '{"compilerOptions":{"strict":true,"target":"ES2022","noUncheckedIndexedAccess":true}}',
  );
  assert.equal(
    lint("separate-project", floating, path.join(nested, "Other.vue")).diagnostics.length,
    1,
  );
  assert.equal(lint("original-project-after-other").diagnostics.length, 1);
  write(target, rows);
} else {
  assert.equal(process.platform, "linux");
  assert.equal(availableParallelism(), 16);
  assert.equal(process.env.GOMAXPROCS, undefined, "baseline must retain the Go runtime's default");
  const source = text("git", ["rev-parse", "HEAD"]);
  assert.equal(source, process.env.SOURCE_SHA);
  const base = "c773ec34518e1eb325a48efa28cb49c8394ec1e9";
  const helper = "npm/ui/scripts/source-quality/lint-sfc.ts";
  const original = execFileSync("git", ["show", `${base}:${helper}`]);
  const candidate = fs.readFileSync(helper);
  const output = outputDirectory();
  const build = freezeBuild(root, output, helper);
  const runtimeHash = hash(fs.readFileSync(runtime));
  const nativeRequire = createRequire(import.meta.url);
  const binding = nativeRequire(path.join(native, "index.js"));
  const identity = nativeRequire(
    path.join(native, "native-binding-identity.js"),
  ).getBindingIdentity(binding);
  assert.equal(identity.kind, "native");
  assert.equal(binding.getNativeBuildToken(), identity.token);
  write(path.join(output, "source.json"), {
    source,
    base,
    helper,
    originalSha256: hash(original),
    candidateSha256: hash(candidate),
    sourceIdentity: build.source,
    image: build.binary,
    bindingIdentity: identity,
    runtime: {
      path: runtime,
      sha256: runtimeHash,
      version: text(runtime, ["--version"]),
    },
    node: process.version,
    parallelism: availableParallelism(),
    workers: 8,
    cpuPerWorker: 2,
    goReference: "https://pkg.go.dev/runtime#GOMAXPROCS",
    procedure:
      "One normal build:ci; original/candidate helper bytes for full UI check; four independent native packet passes in ABBA order. No retries, timeout changes or session reuse.",
  });
  fs.writeFileSync(path.join(output, "baseline-helper.ts"), original);
  fs.writeFileSync(path.join(output, "candidate-helper.ts"), candidate);

  const runs: Record<string, unknown>[] = [];
  async function capture(
    name: string,
    command: string,
    args: string[],
    env: NodeJS.ProcessEnv = process.env,
    expectedHelper: Buffer = candidate,
  ) {
    build.assertFrozen(expectedHelper);
    assert.equal(hash(fs.readFileSync(runtime)), runtimeHash);
    const stdout = fs.openSync(path.join(output, `${name}.stdout`), "wx");
    const stderr = fs.openSync(path.join(output, `${name}.stderr`), "wx");
    const started = performance.now();
    const child = spawn(command, args, { env, stdio: ["ignore", stdout, stderr] });
    assert.ok(child.pid, `spawn ${name}`);
    const monitor = spawn(
      process.execPath,
      [
        path.join(home, "resources.ts"),
        String(child.pid),
        path.join(output, `${name}.resources.json`),
      ],
      { stdio: "inherit" },
    );
    // Attach before either child exits, including very short worker commands.
    const monitored = once(monitor, "exit");
    const [status, signal] = await once(child, "exit");
    const milliseconds = performance.now() - started;
    const [monitorStatus] = await monitored;
    assert.equal(monitorStatus, 0, `resource observer: ${name}`);
    fs.closeSync(stdout);
    fs.closeSync(stderr);
    const row = { name, command: [command, ...args], status, signal, milliseconds };
    runs.push(row);
    write(path.join(output, `${name}.command.json`), row);
    build.assertFrozen(expectedHelper);
    assert.equal(hash(fs.readFileSync(runtime)), runtimeHash);
    return row;
  }

  // Measure the complete existing UI command against the exact original bytes.
  try {
    for (const mode of ["baseline", "candidate"]) {
      fs.writeFileSync(helper, mode === "baseline" ? original : candidate);
      await capture(
        `whole-ui-${mode}`,
        "vp",
        ["run", "--filter", "./npm/ui", "check"],
        process.env,
        mode === "baseline" ? original : candidate,
      );
    }
  } finally {
    fs.writeFileSync(helper, candidate);
  }

  const adversarial: unknown[] = [];
  for (const mode of ["baseline", "candidate"]) {
    const name = `adversarial-${mode}`;
    const env =
      mode === "candidate"
        ? sfcLintWorkerEnvironment(process.env, 0, 8, availableParallelism())
        : process.env;
    const result = await capture(
      name,
      process.execPath,
      [
        script,
        "--adversarial",
        path.join(output, "mutation-project"),
        path.join(output, `${name}.json`),
      ],
      env,
    );
    assert.equal(result.status, 0, name);
    adversarial.push(JSON.parse(fs.readFileSync(path.join(output, `${name}.json`), "utf8")));
  }

  const samples: { mode: string; rows: Row[]; milliseconds: number }[] = [];
  for (const [iteration, mode] of ["baseline", "candidate", "candidate", "baseline"].entries()) {
    const name = `packets-${iteration}-${mode}`;
    const target = path.join(output, `${name}.json`);
    const result = await capture(name, process.execPath, [script, "--corpus", mode, target]);
    assert.equal(result.status, 0, name);
    samples.push({
      mode,
      rows: JSON.parse(fs.readFileSync(target, "utf8")) as Row[],
      milliseconds: result.milliseconds,
    });
  }
  // Retain every raw result before checking equivalence or performance.
  write(path.join(output, "runs.json"), runs);
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  write(path.join(output, "summary.json"), {
    source,
    files: samples[0]!.rows.length,
    samples: samples.map(({ mode, milliseconds, rows }) => ({
      mode,
      milliseconds,
      calls: rows.length,
      coldCallMsPerShard: Array.from(
        { length: 8 },
        (_, index) => rows.find((row) => row.shard === index)?.milliseconds,
      ),
    })),
    baselineMeanMs: mean(
      samples.filter(({ mode }) => mode === "baseline").map(({ milliseconds }) => milliseconds),
    ),
    candidateMeanMs: mean(
      samples.filter(({ mode }) => mode === "candidate").map(({ milliseconds }) => milliseconds),
    ),
    wholeUi: runs.filter(({ name }) => String(name).startsWith("whole-ui")),
    limitations: [
      "Two timed samples per variant characterize this workload; no universal performance claim.",
      "Whole UI order is baseline then candidate; raw packet timing uses ABBA.",
      "Process resources are 50ms samples with shared RSS counted in each process.",
    ],
  });
  assert.deepEqual(adversarial[1], adversarial[0], "full mutation/failure/project packets");
  assert.ok(samples[0]!.rows.length > 100);
  const packets = samples[0]!.rows.map(({ packet }) => packet);
  for (const sample of samples) {
    assert.deepEqual(
      sample.rows.map(({ packet }) => packet),
      packets,
      `every result field: ${sample.mode}`,
    );
    assert.ok(
      !sample.rows.some(({ packet }) =>
        packet.diagnostics.some(({ rule }) => rule === "type/corsa-runtime"),
      ),
      `native runtime errors: ${sample.mode}`,
    );
  }
  for (const row of runs.filter(({ name }) => String(name).startsWith("whole-ui")))
    assert.equal(row.status, 0, String(row.name));
  assert.equal(hash(fs.readFileSync(helper)), hash(candidate));
  build.assertFrozen(candidate);
  assert.equal(hash(fs.readFileSync(runtime)), runtimeHash);
}
