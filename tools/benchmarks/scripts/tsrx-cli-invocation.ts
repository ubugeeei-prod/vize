/** Direct normal CLI timing; native byte retention begins only after CLI return. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { withObservationCache, type ObservationCache } from "./pr-performance-invocation-cache.ts";
import { parseGnuTime, writeJson, type Invocation } from "./pr-performance-observation-evidence.ts";
import { nativeCache, requireNativeCache } from "./tsrx-cli-native-cache.ts";
import { fatalUtf8 } from "./tsrx-cli-schema.ts";

export function runCliInvocation(options: Invocation, supplied?: ObservationCache) {
  const execute = (cache: ObservationCache) => {
    assert(!existsSync(options.rawDir), "refuse to overwrite invocation evidence");
    mkdirSync(options.rawDir, { recursive: true });
    const before = nativeCache(cache),
      emptyBefore = Object.values(cache.env).every((path) => readdirSync(path).length === 0);
    if (!supplied) assert(emptyBefore, "fresh supported roots must be empty");
    const env: NodeJS.ProcessEnv = { ...options.env, ...cache.env };
    assert.equal(env.HOME, options.env.HOME, "HOME must be preserved");
    let executable = options.executable,
      args = options.args;
    assert(process.platform === "linux" && existsSync("/usr/bin/timeout"), "GNU timeout required");
    args = [
      "--signal=TERM",
      "--kill-after=2s",
      `${options.timeoutMs / 1000}s`,
      executable,
      ...args,
    ];
    executable = "/usr/bin/timeout";
    const timeFile = join(options.rawDir, "gnu-time.txt");
    if (options.memory) {
      assert(existsSync("/usr/bin/time"), "GNU time required");
      args = ["-v", "-o", timeFile, executable, ...args];
      executable = "/usr/bin/time";
    }
    const startedAt = new Date().toISOString(),
      start = performance.now();
    const result = spawnSync(executable, args, {
      cwd: options.cwd,
      env,
      maxBuffer: 128 * 1024 * 1024,
      timeout: options.timeoutMs + 5000,
      killSignal: "SIGKILL",
    });
    const wallMs = performance.now() - start;
    const stdout = result.stdout ?? Buffer.alloc(0),
      stderr = result.stderr ?? Buffer.alloc(0);
    writeFileSync(join(options.rawDir, "stdout.bin"), stdout);
    writeFileSync(join(options.rawDir, "stderr.bin"), stderr);
    const receipt = {
      startedAt,
      finishedAt: new Date().toISOString(),
      command: { executable: options.executable, args: options.args, cwd: options.cwd, env },
      supervisor: { executable, args, timeoutMs: options.timeoutMs },
      status: result.status,
      signal: result.signal,
      error: result.error?.message ?? null,
      wallMs,
      maxRssBytes:
        options.memory && existsSync(timeFile)
          ? parseGnuTime(readFileSync(timeFile, "utf8"))
          : null,
      rawDir: resolve(options.rawDir),
      cache: {
        root: cache.root,
        cwdPhysical: cache.cwdPhysical,
        roots: cache.env,
        policy: supplied
          ? "independent-arm-twice-primed-supported-roots-v1"
          : "per-invocation-supported-roots-v1",
        emptyBefore,
      },
      timingBoundary:
        "spawnSync actual CLI under identical GNU timeout/taskset/time; timer stops before raw/native file retention; no Node child wrapper",
    };
    writeJson(join(options.rawDir, "invocation.json"), receipt);
    const after = nativeCache(cache, join(options.rawDir, "cache-files"));
    writeJson(join(options.rawDir, "cache-state.json"), { before, after, cache: receipt.cache });
    assert.equal(result.error, undefined);
    assert.equal(result.signal, null);
    if (options.memory) assert(receipt.maxRssBytes !== null, "actual GNU time RSS required");
    if (options.args.includes("check")) requireNativeCache(after);
    return {
      receipt,
      stdout: fatalUtf8(stdout),
      stderr: fatalUtf8(stderr),
      cache: { before, after },
    };
  };
  if (supplied) return execute(supplied);
  let owned = "";
  try {
    return withObservationCache(options.cwd, (cache) => {
      owned = cache.root;
      return execute(cache);
    });
  } finally {
    if (owned) {
      assert(!existsSync(owned), "fresh owner cleanup failed");
      writeJson(join(options.rawDir, "cache-cleanup.json"), { root: owned, removed: true });
    }
  }
}
