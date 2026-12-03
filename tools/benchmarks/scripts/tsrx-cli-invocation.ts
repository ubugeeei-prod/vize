/** Prospective owned-group clock; raw descriptors and original outcome precede interpretation. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import type { ObservationCache } from "./pr-performance-invocation-cache.ts";
import { writeJson, type Invocation } from "./pr-performance-observation-evidence.ts";
import { nativeCache, requireNativeCache } from "./tsrx-cli-native-cache.ts";
import { fatalUtf8 } from "./tsrx-cli-schema.ts";
import { beginRetainedObservationCache } from "./tsrx-observation/cache-lifecycle.ts";
import {
  captureProcessWithFiles,
  type CapturedProcess,
} from "./tsrx-observation/retained-process-capture.ts";
import { PAYLOAD_CLOCK } from "./tsrx-observation/retained-process-guardian.ts";

export function runCliInvocation(options: Invocation, supplied?: ObservationCache) {
  const lease = supplied
    ? null
    : beginRetainedObservationCache(options.cwd, `${options.rawDir}.owner`);
  const cache = supplied ?? lease!.cache;
  try {
    assert(!existsSync(options.rawDir), "refuse to overwrite invocation evidence");
    mkdirSync(options.rawDir, { recursive: true });
    const emptyBefore = Object.values(cache.env).every((path) => readdirSync(path).length === 0);
    if (!supplied) assert(emptyBefore, "fresh supported roots must be empty");
    const before = nativeCache(cache, join(options.rawDir, "cache-before-files"));
    const env: NodeJS.ProcessEnv = Object.fromEntries(
      Object.entries({ ...options.env, ...cache.env }).filter(
        ([key]) => !key.startsWith("TSRX_OBSERVER_") && !key.startsWith("VIZE_PREFLIGHT_"),
      ),
    );
    assert.equal(env.HOME, options.env.HOME, "HOME must be preserved");
    assert(process.platform === "linux" && existsSync("/usr/bin/timeout"), "GNU timeout required");
    let executable = "/usr/bin/timeout";
    let args = [
      "--foreground",
      "--signal=TERM",
      "--kill-after=2s",
      `${options.timeoutMs / 1000}s`,
      options.executable,
      ...options.args,
    ];
    const timeFile = join(options.rawDir, "gnu-time.txt");
    if (options.memory) {
      assert(existsSync("/usr/bin/time"), "GNU time required");
      args = ["-v", "-o", timeFile, executable, ...args];
      executable = "/usr/bin/time";
    }
    writeJson(join(options.rawDir, "invocation-intent.json"), {
      command: { executable: options.executable, args: options.args, cwd: options.cwd, env },
      supervisor: { executable, args, timeoutMs: options.timeoutMs },
      cache,
      clock: PAYLOAD_CLOCK,
      qualified: false,
      interpretation: "pre-launch intent; no original completion yet",
    });
    let processResult: CapturedProcess | undefined, processError: unknown;
    try {
      processResult = captureProcessWithFiles({
        command: [options.executable, ...options.args],
        supervisor: [executable, ...args],
        cwd: options.cwd,
        env,
        rawDir: options.rawDir,
        stdoutFile: join(options.rawDir, "stdout.bin"),
        stderrFile: join(options.rawDir, "stderr.bin"),
        nativeOutcomeFile: join(options.rawDir, "invocation.json"),
        ...(options.memory ? { rssFile: timeFile } : {}),
        observerTimeoutMs: options.timeoutMs + 20_000,
        phase: "normal CLI observation",
      });
    } catch (error: unknown) {
      processError = error;
    }
    let after: ReturnType<typeof nativeCache> | undefined, cacheError: unknown;
    try {
      after = nativeCache(cache, join(options.rawDir, "cache-files"));
    } catch (error: unknown) {
      cacheError = error;
    }
    writeJson(join(options.rawDir, "cache-state.json"), {
      before,
      after: after ?? null,
      cache,
      processError: processError instanceof Error ? processError.message : (processError ?? null),
      cacheError: cacheError instanceof Error ? cacheError.message : (cacheError ?? null),
    });
    if (processError || cacheError)
      throw new AggregateError(
        [processError, cacheError].filter(Boolean),
        "original outcome/raw caches retained; observer admission refused",
      );
    assert(processResult && after, "authenticated process and complete native snapshot required");
    if (options.args.includes("check")) requireNativeCache(after);
    const stdout = fatalUtf8(processResult.stdout),
      stderr = fatalUtf8(processResult.stderr);
    const receipt = {
      command: { executable: options.executable, args: options.args, cwd: options.cwd, env },
      supervisor: { executable, args, timeoutMs: options.timeoutMs },
      status: processResult.status,
      signal: processResult.signal,
      error: processResult.error,
      wallMs: processResult.elapsedNs / 1e6,
      maxRssBytes: processResult.maxRssBytes ?? null,
      rawDir: resolve(options.rawDir),
      originalOutcome: processResult.nativeOutcomePath,
      cache: {
        root: cache.root,
        cwdPhysical: cache.cwdPhysical,
        roots: cache.env,
        policy: supplied ? "independent-arm-explicit-admission-v2" : "fresh-explicit-admission-v2",
        emptyBefore,
      },
      timingBoundary: PAYLOAD_CLOCK,
    };
    writeJson(join(options.rawDir, "invocation-observation.json"), receipt);
    let admitted = false;
    return {
      receipt,
      stdout,
      stderr,
      cache: { before, after },
      admit() {
        assert(!admitted, "invocation cannot be admitted twice");
        try {
          writeJson(join(options.rawDir, "semantic-admission.json"), {
            originalOutcome: processResult!.nativeOutcomePath,
            policy: "caller completed intended full-packet/status/native/cache validation",
            suppliedWarmOwner: !!supplied,
          });
          lease?.admit();
          admitted = true;
        } catch (error: unknown) {
          lease?.preserve(error);
          throw error;
        }
      },
    };
  } catch (error: unknown) {
    if (lease) {
      try {
        lease.preserve(error);
      } catch (ledgerError: unknown) {
        throw new AggregateError([error, ledgerError], `original cache remains at ${cache.root}`);
      }
    }
    throw error;
  }
}
