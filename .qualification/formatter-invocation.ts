/** Qualification-only binary stream transport using the exact reviewed root policy. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import {
  OBSERVATION_CACHE_POLICY,
  withObservationCache,
} from "../tools/benchmarks/scripts/pr-performance-invocation-cache.ts";
import {
  parseGnuTime,
  writeJson,
  type Invocation,
} from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";

export function runFormatterInvocation(options: Invocation & { deadlineMs?: number }) {
  return withObservationCache(options.cwd, (cache) => {
    assert(!existsSync(options.rawDir), "refuse to overwrite raw formatter evidence");
    if (options.memory)
      assert(process.platform === "linux" && existsSync("/usr/bin/time"), "GNU time required");
    mkdirSync(options.rawDir, { recursive: true });
    const env = { ...options.env, ...cache.env };
    let executable = options.executable,
      args = options.args;
    const timedOutByWrapper = process.platform === "linux" && existsSync("/usr/bin/timeout");
    if (timedOutByWrapper) {
      args = [
        "--signal=TERM",
        "--kill-after=2s",
        `${options.timeoutMs / 1000}s`,
        executable,
        ...args,
      ];
      executable = "/usr/bin/timeout";
    }
    const timeFile = join(options.rawDir, "gnu-time.txt");
    if (options.memory) {
      args = ["-v", "-o", timeFile, executable, ...args];
      executable = "/usr/bin/time";
    }
    const startedAt = new Date().toISOString(),
      start = performance.now();
    if (options.deadlineMs !== undefined)
      assert(
        Number.isFinite(options.deadlineMs) && start < options.deadlineMs,
        "fixed collection deadline before child launch; incomplete cohort is HOLD",
      );
    const result = spawnSync(executable, args, {
      cwd: options.cwd,
      env,
      maxBuffer: 32 * 1024 * 1024,
      timeout: timedOutByWrapper ? options.timeoutMs + 5000 : options.timeoutMs,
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
      supervisor: {
        executable,
        args,
        timeoutMs: options.timeoutMs,
        processGroupTimeout: timedOutByWrapper,
        noNewInvocationAfterMonotonicMs: options.deadlineMs ?? null,
      },
      status: result.status,
      signal: result.signal,
      error: result.error?.message ?? null,
      wallMs,
      maxRssBytes:
        options.memory && existsSync(timeFile)
          ? parseGnuTime(readFileSync(timeFile, "utf8"))
          : null,
      rawDir: resolve(options.rawDir),
      streamEncoding: "raw bytes; never decode before retention",
      cache: {
        policy: OBSERVATION_CACHE_POLICY.id,
        root: cache.root,
        cwdPhysical: cache.cwdPhysical,
        roots: cache.env,
        emptyBefore: true,
      },
    };
    writeJson(join(options.rawDir, "invocation.json"), receipt);
    return { receipt, stdout, stderr };
  });
}
