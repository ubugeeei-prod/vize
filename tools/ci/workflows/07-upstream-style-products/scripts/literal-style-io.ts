import { createHash } from "node:crypto";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export type Json =
  | null
  | boolean
  | number
  | string
  | readonly Json[]
  | { readonly [key: string]: Json };
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
export function object(value: unknown, label: string): Record<string, unknown> {
  if (!isObject(value)) throw new Error(`${label}: expected object`);
  return value;
}
export function keys(
  value: unknown,
  names: readonly string[],
  label: string,
): Record<string, unknown> {
  const row = object(value, label);
  if (Object.keys(row).sort().join("\0") !== [...names].sort().join("\0"))
    throw new Error(`${label}: incorrect fields`);
  return row;
}
export function string(value: unknown, label: string): string {
  if (typeof value !== "string") throw new Error(`${label}: expected string`);
  return value;
}
export function array(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${label}: expected array`);
  return value;
}
export function integer(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw new Error(`${label}: expected nonnegative integer`);
  return value;
}
export function boolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") throw new Error(`${label}: expected boolean`);
  return value;
}
export function json(value: unknown): Json {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map(json);
  const row = object(value, "JSON");
  return Object.fromEntries(Object.entries(row).map(([key, child]) => [key, json(child)]));
}
export function decode(bytes: Buffer): string {
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}
export function parse(bytes: Buffer): unknown {
  return JSON.parse(decode(bytes));
}
export function readJson(path: string): unknown {
  return parse(readFileSync(path));
}
export function sha(bytes: Buffer | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}
export function writeJson(path: string, value: Json): void {
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
}
type Callable = (...args: unknown[]) => unknown;
function isCallable(value: unknown): value is Callable {
  return typeof value === "function";
}
export function callable(owner: unknown, name: string): { owner: object; method: Callable } {
  if ((typeof owner !== "object" || owner === null) && typeof owner !== "function")
    throw new Error(`Missing provider ${name}`);
  const method: unknown = Reflect.get(owner, name);
  if (!isCallable(method)) throw new Error(`Missing provider method ${name}`);
  return { owner, method };
}
export function call(owner: unknown, name: string, args: readonly unknown[]): unknown {
  const selected = callable(owner, name);
  return Reflect.apply(selected.method, selected.owner, args);
}
const defaultWorkDeadline = Date.now() + 45 * 60 * 1000;
export function workDeadline(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.VIZE_LITERAL_WORK_DEADLINE_MS;
  if (raw === undefined) return defaultWorkDeadline;
  if (!/^[0-9]+$/.test(raw)) throw new Error("Invalid absolute work deadline");
  return integer(Number(raw), "absolute work deadline");
}
export function remainingWorkMs(env: NodeJS.ProcessEnv = process.env): number {
  const remaining = workDeadline(env) - Date.now();
  if (remaining <= 0) throw new Error("Absolute work deadline reached; retain evidence and stop");
  return remaining;
}
type RunLimits = { readonly childTimeoutMs?: number; readonly absoluteDeadlineMs?: number };
export function run(
  command: string,
  args: readonly string[],
  cwd: string,
  custody: string,
  name: string,
  env: NodeJS.ProcessEnv = process.env,
  limits: RunLimits = {},
): Buffer {
  mkdirSync(custody, { recursive: true });
  const startedAt = Date.now();
  const absoluteDeadline = integer(limits.absoluteDeadlineMs ?? workDeadline(env), "work deadline");
  const childTimeout = integer(limits.childTimeoutMs ?? 40 * 60 * 1000, "child timeout");
  if (childTimeout === 0) throw new Error("Child timeout must be positive");
  const deadline = Math.min(absoluteDeadline, startedAt + childTimeout);
  const stdoutPath = join(custody, `${name}.stdout.bin`);
  const stderrPath = join(custody, `${name}.stderr.bin`);
  const childStatusPath = join(custody, `${name}.child-status.json`);
  const childStartedPath = join(custody, `${name}.child-started.json`);
  const requestPath = join(custody, `${name}.request.json`);
  const stdoutFd = openSync(stdoutPath, "w");
  const stderrFd = openSync(stderrPath, "w");
  writeJson(join(custody, `${name}.started.json`), {
    command,
    args: [...args],
    startedAt,
    absoluteDeadline,
    childTimeout,
    deadline,
    stdoutPath,
    stderrPath,
  });
  writeJson(requestPath, {
    command,
    args: [...args],
    cwd,
    deadline,
    childStatusPath,
    childStartedPath,
  });
  let result: SpawnSyncReturns<Buffer>;
  try {
    result = spawnSync(
      process.execPath,
      [
        join(dirname(fileURLToPath(import.meta.url)), "literal-style-process-owner.ts"),
        requestPath,
      ],
      {
        cwd,
        env: { ...env, PATH: dirname(process.execPath) + delimiter + (env.PATH ?? "") },
        stdio: ["ignore", stdoutFd, stderrFd],
        timeout: Math.max(1, deadline - Date.now()) + 3000,
        killSignal: "SIGKILL",
      },
    );
  } finally {
    closeSync(stdoutFd);
    closeSync(stderrFd);
  }
  const stdout = readFileSync(stdoutPath);
  const stderr = readFileSync(stderrPath);
  const ownerStatus = {
    command,
    args: [...args],
    status: result.status,
    signal: result.signal,
    spawnError: result.error?.message ?? null,
    ownerStatus: result.status,
    ownerSignal: result.signal,
    ownerError: result.error?.message ?? null,
    stdoutSha256: sha(stdout),
    stderrSha256: sha(stderr),
    timedOut: result.error !== undefined,
    startedAt,
    deadline,
    absoluteDeadline,
    childTimeout,
  };
  // File-backed raw output and the actual owner status precede all decoding.
  writeJson(join(custody, `${name}.status.json`), ownerStatus);
  if (
    (result.error || result.signal !== null || !existsSync(childStatusPath)) &&
    existsSync(childStartedPath)
  ) {
    const started = keys(readJson(childStartedPath), ["pid"], "child process owner");
    const pid = integer(started.pid, "child pid");
    if (pid <= 1) throw new Error("Invalid child process group");
    try {
      process.kill(-pid, "SIGKILL");
    } catch (error: unknown) {
      if (!(error instanceof Error) || !("code" in error) || error.code !== "ESRCH") throw error;
    }
    ownerStatus.stdoutSha256 = sha(readFileSync(stdoutPath));
    ownerStatus.stderrSha256 = sha(readFileSync(stderrPath));
    writeJson(join(custody, `${name}.status.json`), ownerStatus);
  }
  if (!existsSync(childStatusPath))
    throw new Error(
      `${name}: process failed before terminal receipt; inspect raw files/started status`,
    );
  const terminal = keys(
    readJson(childStatusPath),
    ["status", "signal", "spawnError", "timedOut", "groupDrained", "forcedCleanup", "groupError"],
    "child terminal status",
  );
  const status = terminal.status === null ? null : integer(terminal.status, "child exit status");
  const signal = terminal.signal === null ? null : string(terminal.signal, "child exit signal");
  const spawnError =
    terminal.spawnError === null ? null : string(terminal.spawnError, "child spawn error");
  const timedOut = boolean(terminal.timedOut, "child timed out");
  const groupDrained = boolean(terminal.groupDrained, "owned process group drained");
  const forcedCleanup = boolean(terminal.forcedCleanup, "group required forced cleanup");
  const groupError =
    terminal.groupError === null ? null : string(terminal.groupError, "group drain error");
  writeJson(join(custody, `${name}.status.json`), {
    ...ownerStatus,
    status,
    signal,
    spawnError,
    timedOut,
    groupDrained,
    forcedCleanup,
    groupError,
  });
  if (
    result.error ||
    result.status !== 0 ||
    result.signal !== null ||
    spawnError !== null ||
    status !== 0 ||
    signal !== null ||
    timedOut ||
    !groupDrained ||
    forcedCleanup ||
    groupError !== null
  )
    throw new Error(`${name}: process failed; inspect retained raw bytes/status`);
  return stdout;
}
