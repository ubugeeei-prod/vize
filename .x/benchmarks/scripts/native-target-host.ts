/** Actual default Vite builds and watcher-driven dev, reusing the original qualified source images. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import {
  clearHostCaches,
  hash,
  hostEnvironment,
  orders,
  originalReport,
  outputFiles,
  productionFeatures,
  roles,
} from "./native-target-host-common.ts";
import { reportInput } from "./vite-client-resolution-profile.ts";
import { observedNativeWork, type NativeCall } from "./native-target-host-observed.ts";
import { verifiedReplay } from "./native-target-host-replay.ts";
import { recordedCrate } from "../../support/role-move-source.ts";
import type { Report, SourceRole } from "./imported-props-types.ts";
import {
  sameBytes,
  sameValue,
  sameDevIdentity,
  sameNativeIdentity,
  type DevIdentity,
} from "./native-target-host-identity.ts";
import { resourceBreadcrumb } from "./native-target-host-resource.ts";

const source = path.dirname(fileURLToPath(import.meta.url));
const nativeRoot = path.resolve(process.argv[2] ?? "");
const original = originalReport(
  JSON.parse(fs.readFileSync(path.join(nativeRoot, "report.json"), "utf8")) as Report,
);
const replay = verifiedReplay(nativeRoot, original);
assert.equal(
  process.platform,
  "linux",
  "this additional host comparison requires GNU time on Linux",
);
const out = path.join(nativeRoot, "default-vite-host"),
  root = path.join(out, "consumer");
const breadcrumb = (name: string, extra: Record<string, unknown> = {}) =>
  resourceBreadcrumb(path.join(nativeRoot, "observer-resources.jsonl"), name, extra);
assert(!fs.existsSync(out), "one untouched host experiment per actual native run");
fs.mkdirSync(root, { recursive: true });
fs.writeFileSync(
  path.join(root, "package.json"),
  JSON.stringify({ private: true, type: "module" }),
);
if (replay) fs.copyFileSync(replay.packageLock, path.join(root, "package-lock.json"));
const env = { ...hostEnvironment(process.env), RAYON_NUM_THREADS: "16", COMPILER: "vize" };
const result = {
  schema: "vize.nativeTargetHost.v1",
  status: "attempt",
  packageVersion: "0.815.0",
  sources: original.sources,
  replayAuthority: replay?.authority ?? null,
  replayAuthoritySHA256: replay?.authoritySHA256 ?? null,
  interpretation:
    "Fresh CLI processes, default vize(), Vite/Vize disk caches removed before every invocation. OS file caches are uncontrolled. Same pinned public JS, changed exact native images. This is a generated Vite fixture, not the private dmnlk tsrs project or a process-only startup claim.",
  inputs: {} as Record<string, string>,
  cold: [] as Record<string, unknown>[],
  dev: [] as Record<string, unknown>[],
};
const retain = () =>
  fs.writeFileSync(path.join(out, "host-report.json"), JSON.stringify(result, null, 2) + "\n");
retain();
const features =
  replay?.features ??
  Object.fromEntries(
    roles.map((side) => {
      const provider = original.sources[side];
      assert(provider);
      // A source from before the role-folder move builds the crate under its recorded name.
      const ffi = provider.cargoArgs[5];
      assert(ffi === "vize_ffi" || ffi === recordedCrate("vize_ffi"));
      assert.deepEqual(provider.cargoArgs, [
        "build",
        "--locked",
        "--profile",
        "ci-opt",
        "-p",
        ffi,
        "--features",
        "napi,legacy",
      ]);
      return [side, productionFeatures(provider.target, ffi)];
    }),
  );
fs.writeFileSync(path.join(out, "cargo-features.json"), JSON.stringify(features, null, 2) + "\n");
function run(
  program: string,
  args: string[],
  name: string,
  extra: NodeJS.ProcessEnv = {},
  timeout = 180_000,
) {
  const child = spawnSync(program, args, {
    cwd: root,
    env: { ...env, ...extra },
    encoding: "utf8",
    timeout,
    maxBuffer: 32 << 20,
  });
  breadcrumb(name + "/child-returned", {
    status: child.status,
    signal: child.signal,
    error: child.error?.message ?? null,
  });
  fs.writeFileSync(path.join(out, name + ".log"), (child.stdout ?? "") + (child.stderr ?? ""));
  assert.ifError(child.error);
  assert.equal(child.status, 0, `${name}: ${child.stderr?.slice(-3000)}`);
}
const npm =
  process.env.npm_execpath ??
  path.resolve(path.dirname(process.execPath), "../lib/node_modules/npm/bin/npm-cli.js");
assert(fs.existsSync(npm));
run(
  process.execPath,
  [
    npm,
    "install",
    "--save-exact",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    "@vizejs/vite-plugin@0.815.0",
    "@vizejs/native@0.815.0",
    "vite@8.4.0",
    "vue@3.5.46",
    "typescript@6.0.3",
  ],
  "install-host",
  {},
  300_000,
);
const lock = fs.readFileSync(path.join(root, "package-lock.json"));
if (replay)
  assert.equal(hash(lock), replay.packageLockSHA256, "retain the producer's exact JS lock");
result.inputs["package-lock.json"] = hash(lock);
for (const side of roles) {
  const provider = original.sources[side];
  assert(provider?.image && provider.imageSha256);
  const image = replay?.images[side] ?? provider.image;
  assert.equal(hash(fs.readFileSync(image)), provider.imageSha256);
  fs.writeFileSync(
    path.join(out, `${side}-provider.json`),
    JSON.stringify({
      sha: provider.sha,
      image,
      imageSha256: provider.imageSha256,
      token: provider.token,
    }),
  );
}
for (const [file, name] of [
  ["generate.mjs", "generate.mjs.txt"],
  ["index.html", "index.html.txt"],
  ["tsconfig.json", "tsconfig.json.txt"],
] as const) {
  const bytes = reportInput(name);
  result.inputs[file] = hash(bytes);
  fs.writeFileSync(path.join(root, file), bytes);
}
// No compiler timing wrapper, explicit scan, batching, or experimental options.
const config = `import vize from '@vizejs/vite-plugin';\nimport {defineConfig} from 'vite';\nexport default defineConfig({builder:{},environments:{client:{build:{outDir:'dist/client'}},ssr:{build:{outDir:'dist/server',rollupOptions:{input:'src/entry-server.ts'}}},worker:{consumer:'server',build:{outDir:'dist/worker',rollupOptions:{input:'src/worker.ts'}}}},plugins:[vize()],logLevel:'error'});\n`;
fs.writeFileSync(path.join(root, "vite.config.ts"), config);
result.inputs["vite.config.ts"] = hash(config);
const preload = path.join(source, "native-target-host-preload.ts"),
  devWorker = path.join(source, "native-target-host-dev.ts");
const cli = path.join(root, "node_modules/vite/bin/vite.js");
const providerEnv = (side: SourceRole): NodeJS.ProcessEnv => ({
  NATIVE_TARGET_PROVIDER: path.join(out, `${side}-provider.json`),
});
const corpus: [string, number][] = [
  ["inline", 1],
  ["local", 1],
  ["barrel", 200],
  ["barrel", 800],
];
function clock(args: string[], name: string, extra: NodeJS.ProcessEnv) {
  const metrics = path.join(out, name + ".time");
  const start = performance.now();
  run(
    "/usr/bin/time",
    ["-f", "%U %S %M", "-o", metrics, process.execPath, "--import", preload, ...args],
    name,
    extra,
    180_000,
  );
  const wallMs = performance.now() - start;
  const [user, system, rss] = fs.readFileSync(metrics, "utf8").trim().split(/\s+/u).map(Number);
  assert(
    user !== undefined &&
      system !== undefined &&
      rss !== undefined &&
      [user, system, rss].every(Number.isFinite),
  );
  return { wallMs, cpuMs: (user + system) * 1000, peakRssKiB: rss };
}
function nativeWork(file: string, side: SourceRole, multiTarget = true) {
  const value = JSON.parse(fs.readFileSync(file, "utf8")) as {
    source: string;
    token: string;
    imageSha256: string;
    calls: NativeCall[];
  };
  const provider = original.sources[side];
  assert.equal(value.source, provider?.sha);
  assert.equal(value.token, provider?.token);
  assert.equal(value.imageSha256, provider?.imageSha256);
  const conserved = observedNativeWork(value.calls);
  if (multiTarget)
    assert(
      (conserved.work["build/compileSfcBatchForTargets"] ?? 0) > 0,
      "production build must execute actual multi-target native compilation",
    );
  return {
    conserved,
    completeCallsSha256: hash(JSON.stringify(value.calls)),
    calls: value.calls.length,
  };
}
for (const [mode, modules] of corpus) {
  const fixture = `${mode}-${modules}`;
  run(
    process.execPath,
    ["generate.mjs", "1000", "0", mode, String(modules)],
    "generate-" + fixture,
  );
  result.inputs[fixture] = hash(JSON.stringify(outputFiles(path.join(root, "src"))));
  let expectedOutputs: ReturnType<typeof outputFiles> | undefined;
  const golden = path.join(out, "outputs", fixture);
  let expectedWork: ReturnType<typeof observedNativeWork> | undefined;
  for (const side of roles) {
    clearHostCaches(root);
    const observed = path.join(out, `${fixture}-${side}-native.json`);
    run(
      process.execPath,
      ["--import", preload, cli, "build", "--app"],
      `observe-${fixture}-${side}`,
      { ...providerEnv(side), NATIVE_TARGET_OBSERVE: observed },
    );
    const outputs = outputFiles(path.join(root, "dist"));
    if (!expectedOutputs) {
      expectedOutputs = outputs;
      fs.cpSync(path.join(root, "dist"), golden, { recursive: true });
    }
    sameValue(outputs, expectedOutputs, "all complete default-build outputs");
    for (const file of outputs)
      sameBytes(
        fs.readFileSync(path.join(root, "dist", file.path)),
        fs.readFileSync(path.join(golden, file.path)),
        `complete build/${fixture}/${file.path}`,
      );
    const work = nativeWork(observed, side);
    expectedWork ??= work.conserved;
    sameNativeIdentity(work.conserved, expectedWork, "complete per-file native work");
    fs.writeFileSync(
      path.join(out, `observe-${fixture}-${side}.json`),
      JSON.stringify({ outputs, native: work }) + "\n",
    );
  }
  for (const [round, order] of orders.entries())
    for (const side of order) {
      clearHostCaches(root);
      const name = `${fixture}-${round}-${side}`;
      const metrics = clock([cli, "build", "--app"], name, providerEnv(side));
      const outputs = outputFiles(path.join(root, "dist"));
      sameValue(outputs, expectedOutputs, "all timed default-build outputs");
      for (const file of outputs)
        sameBytes(
          fs.readFileSync(path.join(root, "dist", file.path)),
          fs.readFileSync(path.join(golden, file.path)),
          `complete timed build/${fixture}/${file.path}`,
        );
      assert.equal(
        hash(fs.readFileSync(path.join(root, "package-lock.json"))),
        result.inputs["package-lock.json"],
      );
      result.cold.push({ fixture, side, round, ...metrics, outputs });
      retain();
    }
  if (mode !== "inline") {
    let expectedDev: DevIdentity | undefined;
    let expectedDirectory: string | undefined;
    let expectedDevWork: ReturnType<typeof observedNativeWork> | undefined;
    for (const side of roles) {
      clearHostCaches(root);
      const name = `observe-dev-${fixture}-${side}`,
        receipt = path.join(out, name + ".native.json"),
        report = path.join(out, name + ".json");
      run(process.execPath, ["--import", preload, devWorker, report], name, {
        ...providerEnv(side),
        NATIVE_TARGET_COMPONENTS: "1000",
        NATIVE_TARGET_OBSERVE: receipt,
      });
      breadcrumb(name + "/before-report-parse");
      const dev = JSON.parse(fs.readFileSync(report, "utf8")) as DevIdentity & {
        complete: boolean;
      };
      assert.equal(dev.complete, true);
      const directory = report + ".identity";
      expectedDev ??= dev;
      expectedDirectory ??= directory;
      breadcrumb(name + "/before-complete-identity");
      sameDevIdentity(dev, expectedDev, directory, expectedDirectory, name);
      breadcrumb(name + "/before-native-work");
      const work = nativeWork(receipt, side, false);
      expectedDevWork ??= work.conserved;
      sameNativeIdentity(work.conserved, expectedDevWork, "complete dev native work");
      breadcrumb(name + "/complete");
    }
    for (const [round, order] of orders.entries())
      for (const side of order) {
        clearHostCaches(root);
        const name = `dev-${fixture}-${round}-${side}`,
          report = path.join(out, name + ".json");
        const metrics = clock([devWorker, report], name, {
          ...providerEnv(side),
          NATIVE_TARGET_COMPONENTS: "1000",
        });
        const dev = JSON.parse(fs.readFileSync(report, "utf8")) as DevIdentity & {
          complete: boolean;
        };
        assert.equal(dev.complete, true);
        assert(expectedDev && expectedDirectory);
        sameDevIdentity(dev, expectedDev, report + ".identity", expectedDirectory, name);
        result.dev.push({ fixture, side, round, ...metrics, report: path.basename(report) });
        retain();
      }
  }
}
result.status = "measured";
retain();
// Keep original lock, source/provider receipts and all observed packets; dependencies are reproducible.
fs.rmSync(path.join(root, "node_modules"), { recursive: true, force: true });
