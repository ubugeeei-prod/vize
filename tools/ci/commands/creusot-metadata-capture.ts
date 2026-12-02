// Preserve actual bytes and termination before metadata decoding or assertions.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { closeSync, openSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";

let sequence = 0;
export function captureMetadata(
  command: readonly string[],
  directory: string,
  cwd?: string,
): Buffer {
  const [file, ...args] = command;
  assert(file && isAbsolute(directory) && realpathSync(directory) === directory);
  const prefix = join(directory, String(sequence++));
  const stdout = `${prefix}.stdout`,
    stderr = `${prefix}.stderr`;
  const out = openSync(stdout, "wx", 0o600);
  let errorFd: number | undefined;
  let exitCode: number | null = null,
    signal: string | null = null,
    error: string | null = null;
  let pid: number | null = null;
  try {
    errorFd = openSync(stderr, "wx", 0o600);
    const result = spawnSync(file, args, { cwd, stdio: ["ignore", out, errorFd] });
    exitCode = result.status;
    signal = result.signal;
    pid = result.pid;
    error = result.error?.message ?? null;
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught);
  } finally {
    closeSync(out);
    if (errorFd !== undefined) closeSync(errorFd);
  }
  writeFileSync(
    `${prefix}.status.json`,
    `${JSON.stringify({
      command,
      cwd: cwd ?? process.cwd(),
      exitCode,
      signal,
      error,
      pid,
      stdout,
      stderr,
    })}\n`,
    { flag: "wx", mode: 0o600 },
  );
  assert(
    exitCode === 0 && signal === null && error === null,
    `metadata command failed; raw stdout/stderr/status retained at ${prefix}`,
  );
  return readFileSync(stdout);
}
