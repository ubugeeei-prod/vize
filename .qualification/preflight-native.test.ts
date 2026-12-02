import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { withObservationCache } from "../tools/benchmarks/scripts/pr-performance-invocation-cache.ts";
import { RetentionStore, verifyWitnessRetention } from "./cache-campaign-retention.ts";
import { sha, object } from "./cache-campaign-schema.ts";
import {
  runPreflightNative as asyncPreflightNative,
  type PreflightNativeOptions,
  type PreflightNativeResult,
} from "./preflight-native.ts";
import {
  fixtureBuildInfo,
  fixtureMalformedReceipt,
  fixtureStderr,
} from "./preflight-native-fixture.ts";
import type { CacheWitness } from "./cache-campaign-cache.ts";

const fixture = fileURLToPath(new URL("./preflight-native-fixture.ts", import.meta.url));
// Keep the frozen synchronous cache helper alive while the typed dispatcher awaits the async API.
function runPreflightNative(options: PreflightNativeOptions): PreflightNativeResult {
  const echo = options.env.VIZE_FIXTURE_ECHO;
  assert(echo);
  const configuration = join(dirname(echo), "typed-preflight-options.json");
  writeFileSync(configuration, JSON.stringify(options));
  const result = spawnSync(process.execPath, [fixture, "--invoke-wrapper", configuration], {
    encoding: "utf8",
    maxBuffer: 1024 * 1024,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
  const value: unknown = JSON.parse(result.stdout);
  object(value, "typed dispatcher result");
  if (value.ok === false) {
    assert(typeof value.error === "string");
    throw new Error(value.error);
  }
  assert.equal(value.ok, true);
  assert(value.status === null || typeof value.status === "number");
  assert(value.signal === null || value.signal === "SIGKILL" || value.signal === "SIGTERM");
  assert(
    typeof value.stdout === "string" &&
      typeof value.stderr === "string" &&
      typeof value.exitCode === "number" &&
      typeof value.receiptPath === "string",
  );
  assert(value.refusal === null || typeof value.refusal === "string");
  return {
    status: value.status,
    signal: value.signal,
    stdout: Buffer.from(value.stdout, "base64"),
    stderr: Buffer.from(value.stderr, "base64"),
    exitCode: value.exitCode,
    receiptPath: value.receiptPath,
    refusal: value.refusal,
  };
}
function fixtureScope(
  run: (
    root: string,
    cwd: string,
    retention: string,
    options: (cache: NodeJS.ProcessEnv, behavior?: string) => PreflightNativeOptions,
  ) => void,
): void {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "preflight-native-controls-"))),
    cwd = join(root, "input"),
    retention = join(root, "preflight-native");
  mkdirSync(cwd);
  try {
    const options = (cache: NodeJS.ProcessEnv, behavior = "valid"): PreflightNativeOptions => ({
      binary: process.execPath,
      args: [fixture, "check", ".", "space argument", "$literal", "--format", "json"],
      cwd,
      retention,
      role: "base",
      lane: "check-1-advisory",
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        LANG: "C",
        LC_ALL: "C",
        RAYON_NUM_THREADS: "1",
        GOMAXPROCS: "8",
        VIZE_BENCH: "1",
        KEEP_NATIVE_VALUE: "preserved",
        ...cache,
        VIZE_PREFLIGHT_BINARY: process.execPath,
        VIZE_PREFLIGHT_RETENTION: retention,
        VIZE_PREFLIGHT_ROLE: "base",
        VIZE_PREFLIGHT_LANE: "check-1-advisory",
        VIZE_PREFLIGHT_MUST_NOT_LEAK: "control",
        VIZE_FIXTURE_ECHO: join(root, "echo.json"),
        VIZE_FIXTURE_BEHAVIOR: behavior,
      },
    });
    run(root, cwd, retention, options);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
function receipt(path: string): Record<string, unknown> {
  const value: unknown = JSON.parse(readFileSync(path, "utf8"));
  object(value, "fixture receipt");
  return value;
}

test("preflight wrapper forwards real child argv environment exit and complete streams before common cleanup", () => {
  fixtureScope((root, cwd, retention, options) => {
    const paths: string[] = [];
    for (const behavior of ["valid", "zero"]) {
      let cacheRoot = "";
      const result = withObservationCache(cwd, (cache) => {
        cacheRoot = cache.root;
        return runPreflightNative(options(cache.env, behavior));
      });
      assert(!existsSync(cacheRoot));
      assert.equal(result.refusal, null);
      assert.equal(result.status, behavior === "zero" ? 0 : 1);
      assert.equal(result.exitCode, result.status);
      assert.equal(result.stderr.toString("utf8"), fixtureStderr);
      const value = receipt(result.receiptPath),
        echo = receipt(join(root, "echo.json"));
      paths.push(result.receiptPath);
      assert.deepEqual(echo.args, options({}, behavior).args.slice(1));
      assert.equal(echo.cwd, cwd);
      object(echo.env, "child env");
      assert.equal(echo.env.KEEP_NATIVE_VALUE, "preserved");
      assert.equal(echo.env.GOMAXPROCS, "8");
      assert.equal(echo.env.RAYON_NUM_THREADS, "1");
      assert(Object.keys(echo.env).every((key) => !key.startsWith("VIZE_PREFLIGHT_")));
      assert(Object.keys(echo.env).every((key) => !key.startsWith("CANON_KEY_")));
      assert.equal(value.role, "base");
      assert.equal(value.lane, "check-1-advisory");
      assert.equal(value.scope, "untimed-native-preflight-integrity-only");
      assert.equal("elapsedNs" in value, false);
      assert.equal("maxRssBytes" in value, false);
      object(value.stdout, "stdout ref");
      object(value.stderr, "stderr ref");
      assert(typeof value.stdout.path === "string" && typeof value.stderr.path === "string");
      assert.deepEqual(readFileSync(value.stdout.path), result.stdout);
      assert.deepEqual(readFileSync(value.stderr.path), result.stderr);
      assert(
        result.stdout.toString("utf8").endsWith("\n \n"),
        "original JSON whitespace must remain unchanged",
      );
      object(value.binaryBefore, "native identity");
      assert.equal(value.binaryBefore.path, realpathSync(process.execPath));
      assert.equal(value.binaryBefore.sha256, sha(readFileSync(process.execPath)));
      verifyWitnessRetention(retention, value.after as CacheWitness);
    }
    assert.equal(new Set(paths).size, 2, "each preflight invocation needs its own raw directory");
  });
});

test("preflight wrapper preserves malformed JSON and receipt bytes before refusing integrity", () => {
  for (const behavior of ["malformed-json", "malformed-cache"])
    fixtureScope((_root, cwd, retention, options) => {
      let cacheRoot = "";
      const result = withObservationCache(cwd, (cache) => {
        cacheRoot = cache.root;
        return runPreflightNative(options(cache.env, behavior));
      });
      assert(!existsSync(cacheRoot));
      assert.equal(result.status, 1);
      assert.equal(result.exitCode, 2);
      assert(result.refusal);
      assert.equal(result.stderr.toString("utf8"), fixtureStderr);
      const value = receipt(result.receiptPath);
      assert(value.beforeManifest && value.afterManifest);
      const after = value.after as CacheWitness;
      if (behavior === "malformed-json") {
        assert.equal(result.stdout.toString("utf8"), "{ malformed JSON bytes\n");
        verifyWitnessRetention(retention, after);
      } else {
        assert(after.invalid);
        const entry = after.receipts[0]!;
        assert(entry.blob);
        assert.equal(readFileSync(join(retention, entry.blob), "utf8"), fixtureMalformedReceipt);
        assert(after.buildInfo[0]!.blob);
      }
    });
});

test("preflight wrapper retains populated fresh-scope bytes and refuses to invoke the child", () => {
  fixtureScope((root, cwd, retention, options) => {
    const result = withObservationCache(cwd, (cache) => {
      writeFileSync(join(cache.env.VIZE_CANON_CACHE_ROOT, "seed.tsbuildinfo"), fixtureBuildInfo);
      writeFileSync(
        join(cache.env.VIZE_CANON_CACHE_ROOT, "seed.receipt.tsbuildinfo"),
        JSON.stringify({ key: "seed" }),
      );
      return runPreflightNative(options(cache.env));
    });
    assert.equal(result.status, null);
    assert.equal(result.exitCode, 2);
    assert.match(result.refusal ?? "", /not genuinely empty/u);
    assert(!existsSync(join(root, "echo.json")));
    const value = receipt(result.receiptPath);
    assert(value.beforeManifest);
    verifyWitnessRetention(retention, value.before as CacheWitness);
  });
});

test("preflight wrapper refuses corrupt retained blobs without masking native output or losing observed bytes", () => {
  fixtureScope((_root, cwd, retention, options) => {
    const store = new RetentionStore(retention),
      original = Buffer.from(fixtureBuildInfo),
      reference = store.put(original),
      path = join(retention, reference.blob);
    chmodSync(path, 0o644);
    writeFileSync(path, Buffer.alloc(original.length));
    const result = withObservationCache(cwd, (cache) => runPreflightNative(options(cache.env)));
    assert.equal(result.status, 1);
    assert.equal(result.exitCode, 2);
    assert(result.refusal);
    assert(result.stdout.toString("utf8").includes("TS2322"));
    assert.equal(result.stderr.toString("utf8"), fixtureStderr);
    const value = receipt(result.receiptPath),
      after = value.after as CacheWitness;
    assert(after.invalid && value.afterManifest);
    const info = after.buildInfo[0]!;
    assert(info.blob && info.retentionError);
    assert.deepEqual(readFileSync(join(retention, info.blob)), original);
  });
});

test("preflight wrapper rejects physical cwd aliases and retention overlap before running a child", () => {
  fixtureScope((root, cwd, _retention, options) => {
    const result = withObservationCache(cwd, (cache) =>
      runPreflightNative({
        ...options(cache.env),
        env: { ...options(cache.env).env, VIZE_CANON_CACHE_ROOT: join(cwd, "canon") },
      }),
    );
    assert.equal(result.exitCode, 2);
    assert.match(result.refusal ?? "", /physically outside cwd/u);
    assert(!existsSync(join(root, "echo.json")));
    withObservationCache(cwd, (cache) => {
      const unsafe = join(cache.root, "retained");
      assert.throws(
        () => runPreflightNative({ ...options(cache.env), retention: unsafe }),
        /physically outside retention/u,
      );
      assert(!existsSync(unsafe));
    });
  });
});

test("preflight native entrypoint is a static typed executable with dispatchable mode", () => {
  const path = fileURLToPath(new URL("./preflight-native.ts", import.meta.url));
  assert.equal(statSync(path).mode & 0o111, 0o111);
  assert(readFileSync(path, "utf8").startsWith("#!/usr/bin/env node\n"));
  assert.equal(typeof asyncPreflightNative, "function");
});

test("preflight timeout retains partial child streams and cache bytes before common cleanup", () => {
  fixtureScope((_root, cwd, retention, options) => {
    let cacheRoot = "";
    const result = withObservationCache(cwd, (cache) => {
      cacheRoot = cache.root;
      return runPreflightNative({ ...options(cache.env, "sleep"), testTimeoutMs: 750 });
    });
    assert(!existsSync(cacheRoot));
    assert.equal(result.exitCode, 2);
    assert(result.refusal);
    assert(result.stdout.toString("utf8").includes("TS2322"));
    assert.equal(result.stderr.toString("utf8"), fixtureStderr);
    const value = receipt(result.receiptPath);
    object(value.supervisor, "timeout supervisor");
    assert.equal(
      value.supervisor.scope,
      process.platform === "win32"
        ? "test-only-direct-child"
        : "dedicated-child-process-group; wrapper excluded",
    );
    assert.equal(value.supervisor.testTimeoutOverride, true);
    assert.equal(value.supervisor.innerTimeoutMs, 750);
    assert.equal(value.supervisor.observerTimeoutMs, 1000);
    assert.equal(value.nativeStatus, null);
    assert(value.afterManifest);
    verifyWitnessRetention(retention, value.after as CacheWitness);
    assert(
      existsSync(join(result.receiptPath, "..", "native-transport.json")),
      "partial transport receipt must precede cache snapshot/refusal",
    );
  });
});
