// Preserve original process bytes and status before any decoding or assertion.
import assert from "node:assert/strict";
import { spawnSync, type SpawnSyncOptionsWithBufferEncoding } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { snapshot } from "./real-project-observation-requests.ts";
import { writeJson } from "./real-project-observation-rss.ts";

export function decode(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}
export function runProcess(
  command: string,
  args: readonly string[],
  destination: string,
  options: Omit<SpawnSyncOptionsWithBufferEncoding, "encoding"> = {},
) {
  const result = spawnSync(command, args, {
    timeout: 60_000,
    maxBuffer: 4 * 1024 * 1024,
    ...options,
    encoding: "buffer",
  });
  const stdout = result.stdout ?? Buffer.alloc(0);
  const stderr = result.stderr ?? Buffer.alloc(0);
  fs.writeFileSync(destination + ".stdout.bin", stdout, { flag: "wx" });
  fs.writeFileSync(destination + ".stderr.bin", stderr, { flag: "wx" });
  writeJson(destination + ".process.json", {
    status: result.status,
    signal: result.signal,
    error: snapshot(result.error),
    stdoutBytes: stdout.length,
    stderrBytes: stderr.length,
    stdoutSha256: createHash("sha256").update(stdout).digest("hex"),
    stderrSha256: createHash("sha256").update(stderr).digest("hex"),
  });
  // Every failure below retains the original byte streams and process status.
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0, "process failed; inspect retained raw status/stdout/stderr");
  return { stdout: decode(stdout), stderr: decode(stderr) };
}
