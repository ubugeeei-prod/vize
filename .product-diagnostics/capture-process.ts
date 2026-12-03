/** Raw descriptors remain open until the bounded owned process group is drained. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { closeSync, openSync } from "node:fs";
export interface CaptureResult {
  status: number | null;
  signal: NodeJS.Signals | null;
  error: string | null;
  directClosed: boolean;
  processGroupId: number | null;
  timeoutMs: number;
  executionTimeoutMs: number;
  cleanupReserveMs: number;
  absoluteDeadlineMs?: number;
  timerOriginMs?: number;
  effectiveDeadlineMs?: number;
  cleanup: {
    residualAtClose: boolean | null;
    killAttempted: boolean;
    confirmed: boolean;
    error: string | null;
  };
}
export async function captureProcess(
  executable: string,
  args: string[],
  options: {
    cwd: string;
    env: NodeJS.ProcessEnv;
    timeout: number;
    stdout: string;
    stderr: string;
    absoluteDeadlineMs?: number;
  },
): Promise<CaptureResult> {
  const absoluteDeadlineMs = options.absoluteDeadlineMs;
  function admit(): void {
    if (absoluteDeadlineMs !== undefined)
      assert(
        Number.isSafeInteger(absoluteDeadlineMs) && absoluteDeadlineMs - Date.now() >= 20,
        "absolute capture deadline reached before process admission",
      );
  }
  admit();
  assert(Number.isFinite(options.timeout) && options.timeout >= 20);
  const stdout = openSync(options.stdout, "wx");
  let stderr: number | undefined;
  try {
    admit();
    stderr = openSync(options.stderr, "wx");
    admit();
    const child = spawn(executable, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ["ignore", stdout, stderr],
      detached: true,
    });
    const timerOriginMs = Date.now();
    const effectiveDeadlineMs =
      absoluteDeadlineMs === undefined
        ? timerOriginMs + options.timeout
        : Math.min(timerOriginMs + options.timeout, absoluteDeadlineMs);
    const timeoutMs =
      absoluteDeadlineMs === undefined
        ? options.timeout
        : Math.max(0, effectiveDeadlineMs - timerOriginMs);
    const cleanupReserveMs = Math.min(2_000, Math.floor(timeoutMs / 4));
    const executionTimeoutMs = timeoutMs - cleanupReserveMs;
    return await new Promise<CaptureResult>((complete) => {
      let settled = false,
        closed = false,
        error: string | null = null;
      let status: number | null = null,
        signal: NodeJS.Signals | null = null;
      let poll: ReturnType<typeof setTimeout> | undefined;
      const cleanup: CaptureResult["cleanup"] = {
        residualAtClose: null,
        killAttempted: false,
        confirmed: false,
        error: null,
      };
      function groupExists(): boolean {
        if (!child.pid) return false;
        try {
          process.kill(-child.pid, 0);
          return true;
        } catch (caught: unknown) {
          if (caught instanceof Error && "code" in caught && caught.code === "ESRCH") return false;
          cleanup.error = caught instanceof Error ? caught.message : String(caught);
          return true;
        }
      }
      function killGroup(): void {
        if (!child.pid) return;
        cleanup.killAttempted = true;
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch (caught: unknown) {
          if (!(caught instanceof Error && "code" in caught && caught.code === "ESRCH"))
            cleanup.error = caught instanceof Error ? caught.message : String(caught);
        }
      }
      function finish(): void {
        if (settled) return;
        settled = true;
        clearTimeout(executionTimer);
        clearTimeout(totalTimer);
        if (poll !== undefined) clearTimeout(poll);
        if (!closed || !cleanup.confirmed || cleanup.error)
          error ??= "owned process group did not reach confirmed completion";
        if (absoluteDeadlineMs !== undefined && Date.now() >= effectiveDeadlineMs)
          error ??= "absolute capture work and cleanup deadline reached";
        complete({
          status,
          signal,
          error,
          directClosed: closed,
          processGroupId: child.pid ?? null,
          timeoutMs,
          executionTimeoutMs,
          cleanupReserveMs,
          ...(absoluteDeadlineMs === undefined
            ? {}
            : { absoluteDeadlineMs, timerOriginMs, effectiveDeadlineMs }),
          cleanup: { ...cleanup },
        });
      }
      function drain(): void {
        if (settled) return;
        if (!groupExists()) {
          cleanup.confirmed = true;
          finish();
          return;
        }
        poll = setTimeout(drain, 10);
      }
      const executionTimer = setTimeout(
        () => {
          error ??= "process exceeded its bounded execution deadline";
          killGroup();
        },
        absoluteDeadlineMs === undefined
          ? executionTimeoutMs
          : Math.max(0, effectiveDeadlineMs - cleanupReserveMs - Date.now()),
      );
      // The cleanup reserve is INSIDE the caller's existing timeout. Unknown
      // direct status or surviving groups refuse; this never extends that cap.
      const totalTimer = setTimeout(
        () => {
          error ??= "process exceeded its bounded work and cleanup deadline";
          killGroup();
          status = closed ? status : child.exitCode;
          signal = closed ? signal : child.signalCode;
          cleanup.confirmed = !groupExists();
          finish();
        },
        absoluteDeadlineMs === undefined
          ? options.timeout
          : Math.max(0, effectiveDeadlineMs - Date.now()),
      );
      child.once("error", (caught) => {
        error = caught.message;
      });
      child.once("close", (code, caughtSignal) => {
        if (settled) return;
        closed = true;
        status = code;
        signal = caughtSignal;
        clearTimeout(executionTimer);
        cleanup.residualAtClose = groupExists();
        if (cleanup.residualAtClose) error ??= "owned descendants remained after direct-child exit";
        if (cleanup.residualAtClose || code !== 0 || error) killGroup();
        drain();
      });
    });
  } finally {
    closeSync(stdout);
    if (stderr !== undefined) closeSync(stderr);
  }
}
