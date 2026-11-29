import { spawn } from "node:child_process";

export interface TypecheckCommandOptions {
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly maxBuffer?: number;
  readonly timeoutMs: number | undefined;
  readonly forceKillDelayMs?: number;
  readonly forceSettleDelayMs?: number;
}

export interface TypecheckCommandResult {
  readonly error: NodeJS.ErrnoException | null;
  readonly signal: NodeJS.Signals | null;
  readonly status: number | null;
  readonly stderr: string;
  readonly stdout: string;
}

const defaultForceKillDelayMs = 5_000;
const defaultForceSettleDelayMs = 10_000;
const defaultMaxBuffer = 1024 * 1024 * 1024;

export function runTypecheckCommand(
  command: string,
  args: readonly string[],
  options: TypecheckCommandOptions,
): Promise<TypecheckCommandResult> {
  const { timeoutMs } = options;
  if (timeoutMs === undefined || !Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
    throw new Error("timeoutMs must be a positive safe integer");
  }
  return new Promise((settle) => {
    let stdout = "";
    let stderr = "";
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let spawnError: NodeJS.ErrnoException | null = null;
    let timeoutError: NodeJS.ErrnoException | null = null;
    let maxBufferError: NodeJS.ErrnoException | null = null;
    let timeoutTimer: NodeJS.Timeout | undefined;
    let forceKillTimer: NodeJS.Timeout | undefined;
    let forceSettleTimer: NodeJS.Timeout | undefined;
    let terminating = false;
    let settled = false;
    const maxBuffer = options.maxBuffer ?? defaultMaxBuffer;
    const forceKillDelayMs =
      options.forceKillDelayMs ?? Math.min(defaultForceKillDelayMs, timeoutMs);
    const forceSettleDelayMs =
      options.forceSettleDelayMs ??
      forceKillDelayMs + Math.min(defaultForceSettleDelayMs, timeoutMs);

    const child = spawn(command, args, {
      cwd: options.cwd,
      detached: process.platform !== "win32",
      env: options.env,
      stdio: ["ignore", "pipe", "pipe"],
    });

    function stopTimers(): void {
      clearTimeout(timeoutTimer);
      clearTimeout(forceKillTimer);
      clearTimeout(forceSettleTimer);
    }

    function settleResult(status: number | null, signal: NodeJS.Signals | null): void {
      if (settled) return;
      settled = true;
      stopTimers();
      settle({
        error: spawnError ?? timeoutError ?? maxBufferError,
        signal,
        status: spawnError == null ? status : null,
        stderr,
        stdout,
      });
    }

    function signalChildTree(signal: NodeJS.Signals): void {
      if (child.pid == null) {
        child.kill(signal);
        return;
      }
      if (process.platform !== "win32") {
        try {
          process.kill(-child.pid, signal);
          return;
        } catch (error) {
          if ((error as NodeJS.ErrnoException | undefined)?.code === "ESRCH") return;
        }
      }
      child.kill(signal);
    }

    function beginTermination(): void {
      if (terminating) return;
      terminating = true;
      signalChildTree("SIGTERM");
      forceKillTimer = setTimeout(() => signalChildTree("SIGKILL"), forceKillDelayMs);
      forceKillTimer.unref?.();
      forceSettleTimer = setTimeout(() => settleResult(null, "SIGKILL"), forceSettleDelayMs);
      forceSettleTimer.unref?.();
    }

    function killForMaxBuffer(streamName: string): void {
      if (maxBufferError != null) return;
      maxBufferError = Object.assign(new Error(`${streamName} maxBuffer exceeded`), {
        code: "ENOBUFS",
      });
      beginTermination();
    }

    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      stdoutBytes += Buffer.byteLength(chunk);
      if (stdoutBytes > maxBuffer) killForMaxBuffer("stdout");
      else stdout += chunk;
    });
    child.stderr?.on("data", (chunk: string) => {
      stderrBytes += Buffer.byteLength(chunk);
      if (stderrBytes > maxBuffer) killForMaxBuffer("stderr");
      else stderr += chunk;
    });
    child.once("error", (error: NodeJS.ErrnoException) => {
      spawnError = error;
      settleResult(null, null);
    });
    child.once("close", (status, signal) => {
      settleResult(status, signal);
    });

    timeoutTimer = setTimeout(() => {
      timeoutError = Object.assign(new Error(`spawn timed out after ${timeoutMs}ms`), {
        code: "ETIMEDOUT",
      });
      beginTermination();
    }, timeoutMs);
    timeoutTimer.unref?.();
  });
}
