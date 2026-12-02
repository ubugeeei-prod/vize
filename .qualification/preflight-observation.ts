/** Untimed preflight observer with raw FD capture and failure-aware cache ownership. */
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { captureProcessWithFiles } from "./retained-process-capture.ts";
import { withRetainedObservationCache } from "./retained-cache-lifecycle.ts";
import { strictUtf8 } from "./raw-bytes.ts";
import type { Invocation } from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
export {
  invocationSucceeded,
  writeJson,
} from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";

export function runObservation(options: Invocation) {
  assert(!options.memory, "preflight transport is excluded from RSS endpoints");
  const owner = options.env.VIZE_PREFLIGHT_RETENTION;
  assert(owner, "explicit preflight evidence owner required");
  return withRetainedObservationCache(options.cwd, owner, (cache) => {
    const env = { ...options.env, ...cache.env };
    assert(
      process.platform === "linux" && existsSync("/usr/bin/timeout"),
      "normal preflights require Linux GNU timeout",
    );
    const supervisor = [
      "/usr/bin/timeout",
      "--foreground",
      "--signal=TERM",
      "--kill-after=2s",
      `${options.timeoutMs / 1000}s`,
      options.executable,
      ...options.args,
    ];
    const startedAt = new Date().toISOString();
    const captured = captureProcessWithFiles({
      command: [options.executable, ...options.args],
      supervisor,
      cwd: options.cwd,
      env,
      rawDir: options.rawDir,
      stdoutFile: join(options.rawDir, "stdout.txt"),
      stderrFile: join(options.rawDir, "stderr.txt"),
      observerTimeoutMs: options.timeoutMs + 20000,
      payloadKind: "preflight-wrapper",
      phase: "untimed-preflight",
    });
    const receipt = {
      startedAt,
      finishedAt: new Date().toISOString(),
      command: { executable: options.executable, args: options.args, cwd: options.cwd, env },
      supervisor: {
        executable: supervisor[0]!,
        args: supervisor.slice(1),
        timeoutMs: options.timeoutMs,
        processGroupTimeout: true,
      },
      status: captured.status,
      signal: captured.signal,
      error: captured.error,
      elapsedNs: captured.elapsedNs,
      wallMs: captured.elapsedNs / 1e6,
      maxRssBytes: null,
      rawDir: resolve(options.rawDir),
      cache: {
        policy: "failure-aware-supported-roots-v2",
        root: cache.root,
        cwdPhysical: cache.cwdPhysical,
        roots: cache.env,
        emptyBefore: true,
      },
    };
    writeFileSync(
      join(options.rawDir, "invocation.json"),
      JSON.stringify(receipt, null, 2) + "\n",
      { flag: "wx" },
    );
    assert.equal(receipt.error, null);
    assert.equal(receipt.signal, null);
    assert(
      receipt.status === 0 || receipt.status === 1,
      "preflight wrapper refused integrity; keep original cache root",
    );
    return { receipt, stdout: strictUtf8(captured.stdout), stderr: strictUtf8(captured.stderr) };
  });
}
