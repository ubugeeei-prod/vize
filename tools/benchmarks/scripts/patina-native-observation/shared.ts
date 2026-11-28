import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  createReadStream,
  mkdirSync,
  openSync,
  closeSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";

export function write(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx" });
}

export async function hash(file: string): Promise<string> {
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(file)) digest.update(chunk);
  return digest.digest("hex");
}

export function text(command: string, args: string[], cwd?: string): string {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    timeout: 60_000,
    maxBuffer: 4 * 1024 * 1024,
  });
  assert.equal(result.status, 0, `${command}: ${result.stderr || result.error}`);
  assert.equal(result.signal, null);
  return result.stdout.trim();
}

export function logged(
  command: string,
  args: string[],
  prefix: string,
  options: { cwd?: string; env?: NodeJS.ProcessEnv; timeout?: number; processGroup?: boolean } = {},
) {
  mkdirSync(dirname(prefix), { recursive: true });
  const stdout = openSync(`${prefix}.stdout`, "wx"),
    stderr = openSync(`${prefix}.stderr`, "wx");
  let result;
  let cleanupError: string | undefined;
  const started = new Date().toISOString();
  try {
    const { processGroup, ...spawnOptions } = options;
    result = spawnSync(command, args, {
      ...spawnOptions,
      timeout: options.timeout ?? 1_800_000,
      stdio: ["ignore", stdout, stderr],
      detached: processGroup === true,
    });
    if (
      processGroup &&
      (result.status !== 0 || result.signal != null || result.error != null) &&
      result.pid > 0
    ) {
      try {
        process.kill(-result.pid, "SIGKILL");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH")
          cleanupError = error instanceof Error ? error.message : String(error);
      }
    }
  } finally {
    closeSync(stdout);
    closeSync(stderr);
  }
  const receipt = {
    command,
    args,
    cwd: options.cwd,
    started,
    ended: new Date().toISOString(),
    status: result.status,
    signal: result.signal,
    error: result.error?.message,
    process_group: options.processGroup === true,
    timeout_ms: options.timeout ?? 1_800_000,
    cleanup_error: cleanupError,
  };
  write(`${prefix}.command.json`, receipt);
  assert.equal(result.status, 0, `${command} failed; retained ${prefix}.stderr`);
  assert.equal(result.signal, null);
  assert.equal(result.error, undefined);
  assert.equal(cleanupError, undefined);
  return receipt;
}

export function readJson(file: string): any {
  return JSON.parse(readFileSync(file, "utf8"));
}

export function exactSha(value: string): string {
  assert.match(value, /^[a-f0-9]{40}$/u, "source must be an exact commit");
  return value;
}
