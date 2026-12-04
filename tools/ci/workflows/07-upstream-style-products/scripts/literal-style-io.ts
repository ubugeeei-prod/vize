import { createHash } from "node:crypto";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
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
  const directStatusPath = childStatusPath + ".direct.json";
  const statusPath = join(custody, `${name}.status.json`);
  const requestPath = join(custody, `${name}.request.json`);
  // A recovery PID/terminal receipt belongs to exactly this fresh invocation.
  // Refuse stale files (including dangling links), preserving every old byte.
  for (const file of [childStartedPath, childStatusPath, directStatusPath]) {
    let absent = false;
    try {
      lstatSync(file);
    } catch (error: unknown) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") absent = true;
      else throw error;
    }
    if (!absent)
      throw new Error("Fresh child receipts required; previous evidence preserved: " + file);
  }
  let stdoutFd: number | undefined;
  let stderrFd: number | undefined;
  let result: SpawnSyncReturns<Buffer> | undefined;
  let setupFailure: { error: unknown } | undefined;
  const retentionErrors: string[] = [];
  const describe = (error: unknown): string =>
    error instanceof Error ? error.message : typeof error === "string" ? error : "Unknown failure";
  try {
    stdoutFd = openSync(stdoutPath, "w");
    stderrFd = openSync(stderrPath, "w");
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
  } catch (error: unknown) {
    setupFailure = { error };
  } finally {
    // Include all opens and receipt writes, and attempt both closes independently.
    for (const fd of [stdoutFd, stderrFd]) {
      if (fd !== undefined) {
        try {
          closeSync(fd);
        } catch (error: unknown) {
          retentionErrors.push("close: " + describe(error));
        }
      }
    }
  }
  const ownerTimedOut =
    result?.error !== undefined && "code" in result.error && result.error.code === "ETIMEDOUT";
  const ownerStatus = {
    command,
    args: [...args],
    status: result?.status ?? null,
    signal: result?.signal ?? null,
    spawnError:
      result?.error?.message ?? (setupFailure === undefined ? null : describe(setupFailure.error)),
    ownerStatus: result?.status ?? null,
    ownerSignal: result?.signal ?? null,
    ownerError:
      result?.error?.message ?? (setupFailure === undefined ? null : describe(setupFailure.error)),
    stdoutSha256: null as string | null,
    stderrSha256: null as string | null,
    timedOut: ownerTimedOut,
    startedAt,
    deadline,
    absoluteDeadline,
    childTimeout,
    rawComplete: false,
    hashesProvisional: true,
  };
  const retainStatus = (state: Json): void => {
    try {
      writeJson(statusPath, state);
    } catch (error: unknown) {
      retentionErrors.push("status retention: " + describe(error));
    }
  };
  const recovery: {
    attempted: boolean;
    pid: number | null;
    error: string | null;
    groupDrained: null;
  } = {
    attempted: false,
    pid: null,
    error: null,
    groupDrained: null,
  };
  const recoverKnownGroup = (): void => {
    if (recovery.attempted || !existsSync(childStartedPath)) return;
    recovery.attempted = true;
    try {
      const started = keys(readJson(childStartedPath), ["pid"], "child process owner");
      const pid = integer(started.pid, "child pid");
      if (pid <= 1) throw new Error("Invalid child process group");
      recovery.pid = pid;
      try {
        process.kill(-pid, "SIGKILL");
      } catch (error: unknown) {
        if (!(error instanceof Error) || !("code" in error) || error.code !== "ESRCH") throw error;
      }
    } catch (error: unknown) {
      recovery.error = describe(error);
    }
    // A sent signal does not prove termination. Any snapshot after recovery
    // stays provisional; no child terminal receipt is created here.
  };
  try {
    // The actual owner outcome is attempted before any raw-byte decoding.
    retainStatus(ownerStatus);
  } finally {
    if (
      result === undefined ||
      result.error ||
      result.signal !== null ||
      !existsSync(childStatusPath)
    )
      recoverKnownGroup();
  }
  let terminal: {
    status: number | null;
    signal: string | null;
    spawnError: string | null;
    timedOut: boolean;
    groupDrained: boolean;
    forcedCleanup: boolean;
    groupError: string | null;
    directStatusError: string | null;
  } | null = null;
  try {
    const row = keys(
      readJson(childStatusPath),
      [
        "status",
        "signal",
        "spawnError",
        "timedOut",
        "groupDrained",
        "forcedCleanup",
        "groupError",
        "directStatusError",
      ],
      "child terminal status",
    );
    terminal = {
      status: row.status === null ? null : integer(row.status, "child exit status"),
      signal: row.signal === null ? null : string(row.signal, "child exit signal"),
      spawnError: row.spawnError === null ? null : string(row.spawnError, "child spawn error"),
      timedOut: boolean(row.timedOut, "child timed out"),
      groupDrained: boolean(row.groupDrained, "owned process group drained"),
      forcedCleanup: boolean(row.forcedCleanup, "group required forced cleanup"),
      groupError: row.groupError === null ? null : string(row.groupError, "group drain error"),
      directStatusError:
        row.directStatusError === null
          ? null
          : string(row.directStatusError, "direct status retention error"),
    };
  } catch (error: unknown) {
    retentionErrors.push("child terminal: " + describe(error));
    recoverKnownGroup();
  }
  if (terminal !== null && !terminal.groupDrained) recoverKnownGroup();
  let directChildOutcome: {
    pid: number | null;
    status: number | null;
    signal: string | null;
    spawnError: string | null;
    timedOut: boolean;
  } | null = null;
  if (existsSync(directStatusPath)) {
    try {
      const direct = keys(
        readJson(directStatusPath),
        ["pid", "status", "signal", "spawnError", "timedOut"],
        "direct child close witness",
      );
      const candidate = {
        pid: direct.pid === null ? null : integer(direct.pid, "direct child pid"),
        status: direct.status === null ? null : integer(direct.status, "direct child exit"),
        signal: direct.signal === null ? null : string(direct.signal, "direct child signal"),
        spawnError:
          direct.spawnError === null ? null : string(direct.spawnError, "direct child start error"),
        timedOut: boolean(direct.timedOut, "direct child timeout"),
      };
      if (
        terminal !== null &&
        (candidate.status !== terminal.status ||
          candidate.signal !== terminal.signal ||
          candidate.spawnError !== terminal.spawnError)
      )
        throw new Error("Direct and fully owned child outcomes disagree");
      if (terminal !== null && candidate.timedOut && !terminal.timedOut)
        throw new Error("Owned timeout cannot decrease after the direct observation");
      const started = keys(readJson(childStartedPath), ["pid"], "actual direct child identity");
      if (candidate.pid !== integer(started.pid, "started child pid"))
        throw new Error("Direct child witness names another invocation");
      directChildOutcome = candidate;
    } catch (error: unknown) {
      retentionErrors.push("direct status: " + describe(error));
      if (terminal === null || !terminal.groupDrained) recoverKnownGroup();
    }
  }

  let stdout: Buffer | null = null;
  for (const [channel, file] of [
    ["stdout", stdoutPath],
    ["stderr", stderrPath],
  ] as const) {
    try {
      const bytes = readFileSync(file);
      if (channel === "stdout") {
        ownerStatus.stdoutSha256 = sha(bytes);
        stdout = bytes;
      } else ownerStatus.stderrSha256 = sha(bytes);
    } catch (error: unknown) {
      retentionErrors.push(channel + " retention: " + describe(error));
      if (terminal === null || !terminal.groupDrained) recoverKnownGroup();
    }
  }
  const rawComplete =
    terminal !== null &&
    terminal.groupDrained &&
    terminal.directStatusError === null &&
    directChildOutcome !== null &&
    !terminal.forcedCleanup &&
    !recovery.attempted &&
    retentionErrors.length === 0;
  retainStatus({
    ...ownerStatus,
    ...(terminal ?? {
      groupDrained: false,
      forcedCleanup: recovery.attempted,
      groupError: recovery.error,
    }),
    timedOut: ownerTimedOut || (terminal?.timedOut ?? false),
    childOutcomeKnown: terminal !== null,
    directChildOutcome,
    rawComplete,
    hashesProvisional: !rawComplete,
    recovery,
    retentionErrors,
  });
  if (setupFailure !== undefined) throw setupFailure.error;
  if (
    result === undefined ||
    result.error ||
    result.status !== 0 ||
    result.signal !== null ||
    terminal === null ||
    terminal.spawnError !== null ||
    terminal.status !== 0 ||
    terminal.signal !== null ||
    terminal.timedOut ||
    !terminal.groupDrained ||
    terminal.forcedCleanup ||
    terminal.groupError !== null ||
    terminal.directStatusError !== null ||
    !rawComplete ||
    retentionErrors.length !== 0 ||
    stdout === null
  )
    throw new Error(`${name}: process failed; inspect retained raw bytes/status`);
  return stdout;
}
