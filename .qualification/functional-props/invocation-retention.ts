/** Keep native files even when a guardian, stream read or packet will subsequently refuse. */
import fs from "node:fs";
import path from "node:path";
import type { CommandCapture } from "../../.github/actions/qualify-normal-observer/command.ts";
import { retainNativeCache } from "./cache-evidence.ts";
import { save, sha } from "./protocol.ts";
export function retainInvocationFiles(
  raw: string,
  root: string,
  context: Record<string, unknown>,
  outcome: CommandCapture | null,
  observerError: unknown,
): {
  stdout: Buffer;
  stderr: Buffer;
  cache: ReturnType<typeof retainNativeCache>;
  issues: string[];
} {
  const issues: string[] = [];
  const direct = outcome?.direct ?? null;
  // Status is independent of whether stream/cache bytes will be readable or valid.
  try {
    save(path.join(raw, "invocation-process.json"), {
      ...context,
      exitCode: direct?.status ?? null,
      signal: direct?.signal ?? null,
      spawnError: direct?.nativeError ?? null,
      actualNativeOutcomeObserved: direct !== null,
      guardian: outcome,
      observerError: observerError === undefined ? null : String(observerError),
      stdoutFile: path.join(raw, "stdout.json"),
      stderrFile: path.join(raw, "stderr.txt"),
      rawFileDescriptors: true,
    });
  } catch (error: unknown) {
    issues.push(`process receipt: ${String(error)}`);
  }
  // Never decode stdout or admit the guardian before all eligible native/source attempts.
  const cache = retainNativeCache(root, path.join(raw, "cache-after"));
  const streams: Record<string, unknown> = {};
  const read = (name: "stdout" | "stderr", file: string): Buffer => {
    try {
      const data = fs.readFileSync(file);
      streams[name] = { file, bytes: data.length, sha256: sha(data) };
      return data;
    } catch (error: unknown) {
      streams[name] = { file, readable: false, error: String(error) };
      issues.push(`${name}: ${String(error)}`);
      return Buffer.alloc(0); // Explicit unreadable state above; never replaces the original file.
    }
  };
  const stdout = read("stdout", path.join(raw, "stdout.json"));
  const stderr = read("stderr", path.join(raw, "stderr.txt"));
  save(path.join(raw, "invocation-retention.json"), {
    streams,
    issues,
    allKnownEligibleAttemptsRecorded: true,
    discoveryAndReadsComplete: cache.issues.length === 0,
    cacheCaptureIssues: cache.issues,
    originalRootPreserved: true,
    validationStarted: false,
  });
  return { stdout, stderr, cache, issues };
}
