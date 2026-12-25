// Preserve actual bytes and termination before metadata decoding or assertions.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { closeSync, lstatSync, openSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";

export interface CapturedCommand {
  stdout: string;
  stderr: string;
  status: string;
}
export interface CaptureOptions {
  cwd?: string;
  inputPath?: string;
  outputPath?: string;
}
let sequence = 0;
export function captureCommand(
  command: readonly string[],
  directory: string,
  options: CaptureOptions = {},
): CapturedCommand {
  const [file, ...args] = command;
  assert(file && isAbsolute(directory) && realpathSync(directory) === directory);
  const prefix = join(directory, String(sequence++));
  const stdout = options.outputPath ?? `${prefix}.stdout`,
    stderr = `${prefix}.stderr`,
    status = `${prefix}.status.json`;
  assert(isAbsolute(stdout) && realpathSync(dirname(stdout)) === dirname(stdout));
  const out = openSync(stdout, "wx", 0o600);
  let input: number | undefined, errorFd: number | undefined;
  let exitCode: number | null = null,
    signal: string | null = null,
    error: string | null = null;
  let pid: number | null = null;
  try {
    errorFd = openSync(stderr, "wx", 0o600);
    if (options.inputPath) {
      assert(
        isAbsolute(options.inputPath) && realpathSync(options.inputPath) === options.inputPath,
      );
      assert(
        lstatSync(options.inputPath).isFile() && !lstatSync(options.inputPath).isSymbolicLink(),
      );
      input = openSync(options.inputPath, "r");
    }
    const result = spawnSync(file, args, {
      cwd: options.cwd,
      stdio: [input ?? "ignore", out, errorFd],
    });
    exitCode = result.status;
    signal = result.signal;
    pid = result.pid;
    error = result.error?.message ?? null;
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught);
  } finally {
    closeSync(out);
    if (input !== undefined) closeSync(input);
    if (errorFd !== undefined) closeSync(errorFd);
  }
  writeFileSync(
    status,
    `${JSON.stringify({ command, cwd: options.cwd ?? process.cwd(), input: options.inputPath ?? null, exitCode, signal, error, pid, stdout, stderr })}\n`,
    { flag: "wx", mode: 0o600 },
  );
  assert(
    exitCode === 0 && signal === null && error === null,
    `metadata command failed; raw stdout/stderr/status retained at ${prefix}`,
  );
  return { stdout, stderr, status };
}
export function captureMetadata(
  command: readonly string[],
  directory: string,
  cwd?: string,
): Buffer {
  return readFileSync(captureCommand(command, directory, { cwd }).stdout);
}
