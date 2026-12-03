/** An owned POSIX process group is admitted only after direct close and kernel-confirmed emptiness. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";

export const PAYLOAD_CLOCK_ID = "tsrx-node-hrtime-before-payload-spawn-to-direct-close-v1" as const;
export interface DirectProcessOutcome {
  status: number | null;
  signal: NodeJS.Signals | null;
  error: string | null;
  nativeError: string | null;
  directClosed: boolean;
  pid: number | null;
  elapsedNs: number | null;
  clockId: typeof PAYLOAD_CLOCK_ID;
  residualAtClose: boolean | null;
}
export interface GroupFinalization {
  residualAtClose: boolean | null;
  killAttempted: boolean;
  confirmed: boolean;
  error: string | null;
}
export interface GroupResult extends DirectProcessOutcome {
  timeoutMs: number;
  executionTimeoutMs: number;
  cleanupReserveMs: number;
  finalization: GroupFinalization;
  hookErrors: { onSpawn: string | null; onDirectClose: string | null };
}
export interface OwnedProcessOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
  stdoutFd: number;
  stderrFd: number;
  onSpawn?: (pid: number) => void;
  onDirectClose?: (outcome: Readonly<DirectProcessOutcome>) => void;
}
function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function runOwnedProcess(
  executable: string,
  args: string[],
  options: OwnedProcessOptions,
): Promise<GroupResult> {
  assert(process.platform !== "win32", "owned process-group confirmation requires POSIX");
  assert(Number.isSafeInteger(options.timeoutMs) && options.timeoutMs >= 20);
  const cleanupReserveMs = Math.min(2000, Math.floor(options.timeoutMs / 4));
  const executionTimeoutMs = options.timeoutMs - cleanupReserveMs;
  const start = process.hrtime.bigint();
  const child = spawn(executable, args, {
    cwd: options.cwd,
    env: options.env,
    detached: true,
    stdio: ["ignore", options.stdoutFd, options.stderrFd],
  });
  return await new Promise<GroupResult>((complete) => {
    let settled = false,
      directClosed = false,
      elapsedNs: number | null = null;
    let status: number | null = null,
      signal: NodeJS.Signals | null = null;
    let error: string | null = null,
      nativeError: string | null = null;
    let poll: ReturnType<typeof setTimeout> | undefined;
    let finalizationTimer: ReturnType<typeof setTimeout> | undefined;
    const hookErrors = { onSpawn: null as string | null, onDirectClose: null as string | null };
    const finalization: GroupFinalization = {
      residualAtClose: null,
      killAttempted: false,
      confirmed: false,
      error: null,
    };
    function probe(): "present" | "absent" | "unknown" {
      if (!child.pid) return "absent";
      try {
        process.kill(-child.pid, 0);
        return "present";
      } catch (caught: unknown) {
        if (caught instanceof Error && "code" in caught && caught.code === "ESRCH") return "absent";
        finalization.error ??= message(caught);
        return "unknown";
      }
    }
    function kill(): void {
      if (!child.pid) return;
      finalization.killAttempted = true;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch (caught: unknown) {
        if (!(caught instanceof Error && "code" in caught && caught.code === "ESRCH"))
          finalization.error ??= message(caught);
      }
    }
    function finish(): void {
      if (settled) return;
      settled = true;
      clearTimeout(executionTimer);
      clearTimeout(totalTimer);
      if (poll) clearTimeout(poll);
      if (finalizationTimer) clearTimeout(finalizationTimer);
      if (!directClosed || !finalization.confirmed || finalization.error)
        error ??= "owned process group did not reach confirmed completion";
      if (!directClosed) child.unref();
      complete({
        status,
        signal,
        error,
        nativeError,
        directClosed,
        pid: child.pid ?? null,
        elapsedNs,
        clockId: PAYLOAD_CLOCK_ID,
        residualAtClose: finalization.residualAtClose,
        timeoutMs: options.timeoutMs,
        executionTimeoutMs,
        cleanupReserveMs,
        finalization: { ...finalization },
        hookErrors: { ...hookErrors },
      });
    }
    function drain(): void {
      if (settled) return;
      const state = probe();
      if (state === "absent") {
        finalization.confirmed = true;
        finish();
        return;
      }
      if (state === "unknown") {
        error ??= "owned process group state is unknown";
        kill();
      }
      poll = setTimeout(drain, 10);
    }
    const executionTimer = setTimeout(() => {
      error ??= "ETIMEDOUT: payload exceeded its bounded execution deadline";
      kill();
    }, executionTimeoutMs);
    const totalTimer = setTimeout(() => {
      error ??= "ETIMEDOUT: owned process group exceeded bounded finalization";
      kill();
      if (!directClosed) {
        status = child.exitCode;
        signal = child.signalCode;
      }
      finalization.confirmed = probe() === "absent";
      finish();
    }, options.timeoutMs);
    child.once("error", (caught: Error) => {
      nativeError = caught.message;
      error ??= nativeError;
    });
    child.once("close", (code, caughtSignal) => {
      // This is the clock end, before the first group probe, persistence hook or drain.
      const end = process.hrtime.bigint();
      if (settled) return;
      directClosed = true;
      elapsedNs = Number(end - start);
      status = code;
      signal = caughtSignal;
      clearTimeout(executionTimer);
      // Read-only signal-zero probe captures initial membership; it is not a /proc census.
      const initial = probe();
      finalization.residualAtClose = initial === "unknown" ? null : initial === "present";
      if (initial === "present") error ??= "owned descendants remained after direct-child close";
      if (initial === "unknown")
        error ??= "owned process group state unknown at direct-child close";
      const direct = Object.freeze({
        status,
        signal,
        error,
        nativeError,
        directClosed,
        pid: child.pid ?? null,
        elapsedNs,
        clockId: PAYLOAD_CLOCK_ID,
        residualAtClose: finalization.residualAtClose,
      });
      try {
        options.onDirectClose?.(direct);
      } catch (caught: unknown) {
        hookErrors.onDirectClose = message(caught);
        error ??= `direct-close persistence hook failed: ${hookErrors.onDirectClose}`;
      }
      // Finalization never borrows the payload's unused execution time.
      finalizationTimer = setTimeout(() => {
        error ??= "ETIMEDOUT: owned process group exceeded cleanup reserve";
        kill();
        finalization.confirmed = probe() === "absent";
        finish();
      }, cleanupReserveMs);
      if (initial !== "absent" || error || hookErrors.onDirectClose) kill();
      drain();
    });
    if (child.pid)
      try {
        options.onSpawn?.(child.pid);
      } catch (caught: unknown) {
        hookErrors.onSpawn = message(caught);
        error ??= `spawn persistence hook failed: ${hookErrors.onSpawn}`;
        kill();
      }
  });
}

export function killAndConfirmProcessGroup(
  pid: number,
  boundMs = 2000,
): {
  pid: number;
  killAttempted: boolean;
  confirmed: boolean;
  error: string | null;
  boundMs: number;
} {
  assert(Number.isSafeInteger(pid) && pid > 1);
  assert(Number.isSafeInteger(boundMs) && boundMs >= 0);
  const result = {
    pid,
    killAttempted: true,
    confirmed: false,
    error: null as string | null,
    boundMs,
  };
  try {
    process.kill(-pid, "SIGKILL");
  } catch (caught: unknown) {
    if (!(caught instanceof Error && "code" in caught && caught.code === "ESRCH"))
      result.error = message(caught);
  }
  const end = process.hrtime.bigint() + BigInt(boundMs) * 1000000n;
  const wait = new Int32Array(new SharedArrayBuffer(4));
  do {
    try {
      process.kill(-pid, 0);
    } catch (caught: unknown) {
      if (caught instanceof Error && "code" in caught && caught.code === "ESRCH") {
        result.confirmed = true;
        return result;
      }
      result.error ??= message(caught);
      return result;
    }
    if (process.hrtime.bigint() >= end) return result;
    Atomics.wait(wait, 0, 0, 10);
  } while (true);
}
