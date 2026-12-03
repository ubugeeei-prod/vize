/** Untimed check controls: complete raw custody before any public/native interpretation. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Invocation } from "../pr-performance-observation-evidence.ts";
import { writeJson } from "../pr-performance-observation-evidence.ts";
import { beginRetainedObservationCache } from "./cache-lifecycle.ts";
import { captureProcessWithFiles, type CapturedProcess } from "./retained-process-capture.ts";
import { retainCacheSnapshot, type RawCacheSnapshot } from "./raw-cache-snapshot.ts";
import { fatalUtf8 } from "./native-context-protocol.ts";
import { controlInvocationSucceeded } from "./control-outcome.ts";

export function runCheckControl(options: Invocation) {
  const lease = beginRetainedObservationCache(options.cwd, `${options.rawDir}.owner`);
  try {
    assert(!existsSync(options.rawDir), "control evidence must be fresh");
    mkdirSync(options.rawDir, { recursive: true });
    assert(Object.values(lease.cache.env).every((root) => readdirSync(root).length === 0));
    const before = retainCacheSnapshot(lease.cache, join(options.rawDir, "cache-before-files"));
    const env = Object.fromEntries(
      Object.entries({ ...options.env, ...lease.cache.env }).filter(
        ([key]) => !key.startsWith("TSRX_OBSERVER_") && !key.startsWith("VIZE_PREFLIGHT_"),
      ),
    );
    assert.equal(env.HOME, options.env.HOME);
    assert(process.platform === "linux" && existsSync("/usr/bin/timeout"), "GNU timeout required");
    const supervisor = [
      "/usr/bin/timeout",
      "--foreground",
      "--signal=TERM",
      "--kill-after=2s",
      `${options.timeoutMs / 1000}s`,
      options.executable,
      ...options.args,
    ];
    writeJson(join(options.rawDir, "invocation-intent.json"), {
      options,
      env,
      supervisor,
      cache: lease.cache,
      untimed: true,
      qualified: false,
    });
    let processResult: CapturedProcess | undefined, processError: unknown;
    try {
      processResult = captureProcessWithFiles({
        command: [options.executable, ...options.args],
        supervisor,
        cwd: options.cwd,
        env,
        rawDir: options.rawDir,
        stdoutFile: join(options.rawDir, "stdout.bin"),
        stderrFile: join(options.rawDir, "stderr.bin"),
        nativeOutcomeFile: join(options.rawDir, "invocation.json"),
        observerTimeoutMs: options.timeoutMs + 20_000,
        phase: "untimed check control",
      });
    } catch (error: unknown) {
      processError = error;
    }
    let snapshot: RawCacheSnapshot | undefined, cacheError: unknown;
    try {
      snapshot = retainCacheSnapshot(lease.cache, join(options.rawDir, "cache-files"));
    } catch (error: unknown) {
      cacheError = error;
    }
    writeJson(join(options.rawDir, "raw-control-state.json"), {
      before: before.reportPath,
      after: snapshot?.reportPath ?? null,
      cache: lease.cache,
      processError: String(processError ?? ""),
      cacheError: String(cacheError ?? ""),
      qualified: false,
    });
    if (processError || cacheError)
      throw new AggregateError(
        [processError, cacheError].filter(Boolean),
        "check-control raw custody incomplete",
      );
    assert(processResult && snapshot?.complete);
    const stdout = fatalUtf8(processResult.stdout),
      stderr = fatalUtf8(processResult.stderr);
    assert(
      controlInvocationSucceeded({ receipt: processResult, stderr }, true),
      "check command failed the original status/signal/error/stderr gate",
    );
    assert(processResult.status === 0 || processResult.status === 1, stderr);
    assert.equal(processResult.signal, null);
    assert.equal(processResult.error, null);
    let admitted = false;
    return {
      stdout,
      stderr,
      status: processResult.status,
      snapshot,
      admit() {
        assert(!admitted, "control cannot be admitted twice");
        writeJson(join(options.rawDir, "semantic-admission.json"), {
          originalOutcome: processResult!.nativeOutcomePath,
          policy: "whole invalid/repair/full-corpus control set and native context validated",
        });
        lease.admit();
        admitted = true;
      },
    };
  } catch (error: unknown) {
    try {
      lease.preserve(error);
    } catch (ledgerError: unknown) {
      throw new AggregateError([error, ledgerError]);
    }
    throw error;
  }
}
