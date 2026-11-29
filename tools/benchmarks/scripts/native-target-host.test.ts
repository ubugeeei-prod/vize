import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import {
  clearHostCaches,
  hostEnvironment,
  originalReport,
  outputFiles,
  productionFeatures,
  roles,
} from "./native-target-host-common.ts";
import type { Report, SourceBuild } from "./imported-props-types.ts";
import {
  observedNativeWork,
  resultSnapshot,
  type NativeCall,
} from "./native-target-host-observed.ts";
import {
  awaitWatcherReady,
  watcherReadiness,
  type PinnedWatcher,
} from "./native-target-host-watch.ts";
import { verifiedReplay } from "./native-target-host-replay.ts";

function report(): Report {
  const source: SourceBuild = {
    root: "/source",
    sha: "1".repeat(40),
    tree: "2".repeat(40),
    token: "3".repeat(32),
    target: "/target",
    cargoArgs: [],
    rustc: "1.100.0",
    lockSha256: "4".repeat(64),
    imageSha256: "5".repeat(64),
  };
  const value: Report = {
    schema: "vize.importedPropsComparison.v1",
    status: "measured",
    node: process.version,
    machine: { platform: process.platform, arch: process.arch, cpus: [], availableParallelism: 16 },
    fixture: {
      generatorSha256: "6".repeat(64),
      components: 1000,
      environments: 3,
      uniqueScriptsControl: true,
      uniqueDependenciesControl: true,
      pugIncludesControl: true,
    },
    recipe: {
      profile: "ci-opt",
      features: "napi,legacy",
      threads: [1, 4, 16],
      chunks: [32, 128, 1000],
      rounds: 3,
      sources: [...roles],
    },
    sources: {
      base: { ...source },
      head: { ...source, sha: "7".repeat(40), imageSha256: "8".repeat(64) },
      aa: { ...source },
    },
    samples: [],
    vue: [],
  };
  const phase = { wallMs: 1, cpuMs: 1, calls: 1, nativeCoreMs: 1, rssBytes: 1, maxRssKiB: 1 };
  const shapes = [
    ["inline", 1],
    ["local", 1],
    ["barrel", 200],
    ["barrel", 800],
    ["unique", 1],
    ["separate", 20],
    ["pug", 1],
  ] as const;
  for (const side of roles)
    for (const [mode, modules] of shapes)
      for (const threads of [1, 4, 16])
        for (const chunk of [32, 128, 1000])
          for (const round of [0, 1, 2])
            value.samples.push({
              side,
              mode,
              modules,
              threads,
              chunk,
              round,
              receipt: "receipt.json",
              cold: phase,
              warm: phase,
            });
  for (const [mode, modules] of shapes)
    for (const round of [0, 1, 2])
      value.vue.push({
        mode,
        modules,
        round,
        cold: { wallMs: 1, cpuMs: 1, sha256: "9".repeat(64) },
        warm: { wallMs: 1, cpuMs: 1, sha256: "9".repeat(64) },
      });
  return value;
}

void test("a complete original cohort is required before the independent host experiment", () => {
  const value = report();
  assert.equal(originalReport(value), value);
  for (const corrupt of [
    (v: Report) => {
      v.status = "attempt";
    },
    (v: Report) => {
      v.samples[0] = { ...v.samples[1]! };
    },
    (v: Report) => {
      v.samples[0]!.threads = 32;
    },
    (v: Report) => {
      v.vue.pop();
    },
    (v: Report) => {
      v.sources.aa!.imageSha256 = "0".repeat(64);
    },
    (v: Report) => {
      v.sources.head!.sha = "main";
    },
  ]) {
    const altered = report();
    corrupt(altered);
    assert.throws(() => originalReport(altered));
  }
});

void test("host environment drops all inherited native/library injection without changing home or ordinary variables", () => {
  assert.deepEqual(
    hostEnvironment({
      HOME: "/real-home",
      PATH: "/bin",
      KEEP: "yes",
      NAPI_RS_NATIVE_LIBRARY_PATH: "/wrong.node",
      vize_TEST: "bad",
      NODE_OPTIONS: "bad",
      node_path: "bad",
      DYLD_INSERT_LIBRARIES: "bad",
      BATCH: "1",
      npm_config_prefix: "bad",
    }),
    { HOME: "/real-home", PATH: "/bin", KEEP: "yes" },
  );
});

void test("cold cleanup removes each tool cache and all output bytes remain observable", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-native-host-control-"));
  try {
    for (const file of [
      "dist/a.js",
      ".vize/cache",
      "node_modules/.vize/cache",
      "node_modules/.vite/cache",
      "src/keep.ts",
    ]) {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), file);
    }
    clearHostCaches(root);
    assert.deepEqual(fs.readFileSync(path.join(root, "src/keep.ts"), "utf8"), "src/keep.ts");
    fs.mkdirSync(path.join(root, "dist/nested"), { recursive: true });
    fs.writeFileSync(path.join(root, "dist/nested/app.js"), "complete output");
    const before = outputFiles(path.join(root, "dist"));
    assert.equal(before.length, 1);
    fs.writeFileSync(path.join(root, "dist/nested/app.js"), "changed output");
    assert.notDeepEqual(outputFiles(path.join(root, "dist")), before);
    fs.symlinkSync(path.join(root, "src/keep.ts"), path.join(root, "dist/escape"));
    assert.throws(() => outputFiles(path.join(root, "dist")));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

void test("only native packet clocks are omitted; nested metadata and the original packet stay intact", () => {
  const packet = { timeMs: 4, targets: [{ timeMs: 3, results: [{ metadata: { timeMs: 2 } }] }] };
  assert.deepEqual(resultSnapshot("compileSfcBatchForTargets", packet), {
    targets: [{ results: [{ metadata: { timeMs: 2 } }] }],
  });
  assert.equal(packet.timeMs, 4);
  assert.equal(packet.targets[0]!.timeMs, 3);
});

void test("actual production Cargo fingerprints retain napi,legacy and reject test-only symbol features", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-native-cargo-features-"));
  const target = path.join(root, "imported-props");
  const write = (crate: string, library: string, features: string[], modern = false) => {
    const directory = modern
      ? path.join(target, "ci-opt/build", crate, "a".repeat(16), "fingerprint")
      : path.join(target, "ci-opt/.fingerprint", `${crate}-abc`);
    const file = path.join(directory, `lib-${library}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      JSON.stringify({
        features: JSON.stringify(features),
        declared_features: '["dyn-symbols","noop"]',
      }),
    );
  };
  try {
    write("napi", "napi", ["napi8", "serde-json"]);
    write("napi-sys", "napi_sys", ["napi8"]);
    write("vize_vitrine", "vize_vitrine", ["napi", "legacy"]);
    assert.equal(productionFeatures(target).length, 3);
    write("napi", "napi", ["napi8", "serde-json"], true);
    write("napi-sys", "napi_sys", ["napi8"], true);
    write("vize_vitrine", "vize_vitrine", ["napi", "legacy"], true);
    assert.equal(productionFeatures(target).length, 6);
    for (const feature of ["dyn-symbols", "noop"]) {
      write("napi", "napi", ["napi8", "serde-json", feature]);
      assert.throws(() => productionFeatures(target));
    }
    write("napi", "napi", ["napi8", "serde-json"]);
    write("napi", "napi", ["napi8", "serde-json", "dyn-symbols"], true);
    assert.throws(() => productionFeatures(target));
    write("napi", "napi", ["napi8", "serde-json"], true);
    write("vize_vitrine", "vize_vitrine", ["napi"]);
    assert.throws(() => productionFeatures(target));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

void test("native conservation permits different batch partitions but detects lost inputs, paths and sharing metadata", () => {
  const call = (names: string[]): NativeCall => ({
    phase: "build",
    api: "compileSfcBatchForTargets",
    files: names.length,
    input: [
      names.map((name) => ({ path: name, source: "source" })),
      { includeHashes: true },
      [{ ssr: false }],
    ],
    result: {
      dependenciesShared: names.map(() => true),
      targets: [
        {
          successCount: names.length,
          failedCount: 0,
          results: names.map((name) => ({
            path: name,
            code: "complete code",
            dependencies: ["/actual/type.ts"],
          })),
        },
      ],
    },
  });
  const expected = observedNativeWork([call(["a.vue", "b.vue"])]);
  assert.deepEqual(observedNativeWork([call(["b.vue"]), call(["a.vue"])]), expected);
  for (const mutate of [
    (v: NativeCall) => {
      (v.input[0] as { source: string }[])[0]!.source = "changed input";
    },
    (v: NativeCall) => {
      (v.result as { dependenciesShared: boolean[] }).dependenciesShared[0] = false;
    },
    (v: NativeCall) => {
      (
        v.result as { targets: { results: { dependencies: string[] }[] }[] }
      ).targets[0]!.results[0]!.dependencies = [];
    },
  ]) {
    const changed = call(["a.vue", "b.vue"]);
    mutate(changed);
    assert.notDeepEqual(observedNativeWork([changed]), expected);
  }
  const malformed = call(["a.vue"]);
  (malformed.result as { targets: { successCount: number }[] }).targets[0]!.successCount = 0;
  assert.throws(() => observedNativeWork([malformed]));
});

void test("watcher readiness binds the exact watched path, rejects pending or stale states, and observes rather than clears throttles", async () => {
  const file = path.resolve("Item0.vue");
  const pending = new Map([[file, { count: 1 }]]);
  const watcher: PinnedWatcher = {
    _readyEmitted: true,
    _throttled: new Map([["change", pending]]),
    closed: false,
    getWatched: () => ({ [path.dirname(file)]: [path.basename(file)] }),
  };
  assert.deepEqual(watcherReadiness(watcher, file), {
    ready: true,
    watched: true,
    changePending: true,
    suppressedChanges: 1,
  });
  assert.equal(watcherReadiness(watcher, path.resolve("other.vue")).watched, false);
  await assert.rejects(awaitWatcherReady(watcher, file, performance.now() - 1));
  assert(pending.has(file), "the observer never clears the production throttle");
  setImmediate(() => pending.delete(file));
  const ready = await awaitWatcherReady(watcher, file, performance.now() + 1000);
  assert.equal(ready.before.changePending, true);
  assert.equal(ready.after.changePending, false);
  watcher._readyEmitted = false;
  assert.equal(watcherReadiness(watcher, file).ready, false);
  watcher.closed = true;
  assert.throws(() => watcherReadiness(watcher, file));
  assert.throws(() => watcherReadiness({} as PinnedWatcher, file));
});

void test("only the explicit frozen replay may select relocated native images", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-replay-authority-"));
  const old = process.env.NATIVE_TARGET_REPLAY_RUN;
  try {
    delete process.env.NATIVE_TARGET_REPLAY_RUN;
    assert.equal(verifiedReplay(root, report()), undefined);
    fs.writeFileSync(path.join(root, "replay-authority.json"), "{}");
    assert.throws(() => verifiedReplay(root, report()), /undeclared/u);
    process.env.NATIVE_TARGET_REPLAY_RUN = "unknown-producer";
    assert.throws(() => verifiedReplay(root, report()));
    process.env.NATIVE_TARGET_REPLAY_RUN = "46205628651";
    assert.throws(() => verifiedReplay(root, report()));
  } finally {
    if (old === undefined) delete process.env.NATIVE_TARGET_REPLAY_RUN;
    else process.env.NATIVE_TARGET_REPLAY_RUN = old;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
