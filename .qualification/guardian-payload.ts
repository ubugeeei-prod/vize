/** Prospective raw-FD observer. Product bytes/argv are unchanged; no buffered relay. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { lifetime, type Lifetime } from "./shipping-budget.ts";
import { sha } from "./types.ts";
import { CLOCK, durable } from "./guardian-schema.ts";
import { probeOwnedGroup, signalOwnedGroup } from "./owned-process-group.ts";

function save(file: string, value: unknown): void {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}
export async function capturePayload(options: {
  binary: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  directory: string;
  mode: "original-gnu" | "direct-native";
  owner?: Lifetime;
  capMs?: number;
  receiptEnv?: NodeJS.ProcessEnv;
  graceMs?: number;
  rawDescriptors?: { stdout: number; stderr: number };
  onSpawn?: (pid: number) => void;
}) {
  const owner = options.owner ?? lifetime();
  owner.assertOpen();
  fs.mkdirSync(options.directory, { recursive: true });
  const stdoutPath = path.join(options.directory, "stdout.bin");
  const stderrPath = path.join(options.directory, "stderr.bin");
  const stdoutFd = options.rawDescriptors?.stdout ?? fs.openSync(stdoutPath, "wx");
  const stderrFd = options.rawDescriptors?.stderr ?? fs.openSync(stderrPath, "wx");
  const rss = path.join(options.directory, "gnu-time.txt");
  const originalGnu = options.mode === "original-gnu";
  const executable = originalGnu ? "/usr/bin/time" : options.binary;
  const args = originalGnu
    ? [
        "-f",
        "%M",
        "-o",
        rss,
        "/usr/bin/timeout",
        "--foreground",
        "--signal=TERM",
        "--kill-after=2s",
        "120s",
        options.binary,
        ...options.args,
      ]
    : options.args;
  // Same Budget.childMs policy, retaining its one actual monotonic observation
  // so custody can verify the clamp independently after controller death.
  const capSelection = {
    requestedCapMs: options.capMs ?? (originalGnu ? 125000 : 120000),
    observedNowMs: owner.budget.nowMs(),
    workDeadlineMs: owner.budget.workDeadlineMs,
  };
  const capMs = Math.min(
    capSelection.requestedCapMs,
    capSelection.workDeadlineMs - capSelection.observedNowMs,
  );
  assert.ok(capMs > 0, "shared work deadline exhausted before launch");
  const supervisor = { executable, args, timeoutMs: capMs, totalOwnedProcessGroup: true };
  const startedAt = new Date().toISOString();
  const command = {
    executable: options.binary,
    args: options.args,
    cwd: options.cwd,
    env: options.receiptEnv ?? options.env,
  };
  durable(path.join(options.directory, "cap-selection.json"), {
    command,
    supervisor,
    capSelection,
    controllerPid: process.pid,
    authority:
      "pre-spawn original min(existing cap, observed remaining work) selection; outside native clock",
  });
  save(path.join(options.directory, "started.json"), {
    command,
    controllerPid: process.pid,
    startedAt,
    pid: null,
    phase: "before-spawn",
    capMs,
    capSelection,
    supervisor,
    workDeadlineMs: owner.budget.workDeadlineMs,
    raw: {
      stdout: stdoutPath,
      stderr: stderrPath,
      mode: "direct inherited regular-file descriptors",
    },
  });
  let status: number | null = null;
  let signal: NodeJS.Signals | null = null;
  let error: string | null = null;
  let pid: number | undefined;
  let closed = false;
  let forced: string | null = null;
  let residualGroupAfterClose = false;
  let groupQuiescent = false;
  const cleanupErrors: string[] = [];
  let timer: NodeJS.Timeout | undefined;
  let outputTimer: NodeJS.Timeout | undefined;
  let unregister: (() => void) | undefined;
  // Same nominal measured boundary as the old invoke: immediately before launch
  // until actual launcher close. Cache capture, readback and parsing follow it.
  const start = process.hrtime.bigint();
  let stop = start;
  let terminate: ((reason: string) => Promise<void>) | undefined;
  let interrupted: (() => void) | undefined;
  const interruption = new Promise<void>((resolve) => {
    interrupted = resolve;
  });
  try {
    const child = spawn(executable, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ["ignore", stdoutFd, stderrFd],
      detached: process.platform !== "win32",
    });
    pid = child.pid;
    const close = new Promise<void>((resolve) => {
      child.once("close", (code, receivedSignal) => {
        // Ported 3fe boundary: take the immutable end clock at callback entry.
        stop = process.hrtime.bigint();
        status = code;
        signal = receivedSignal;
        closed = true;
        try {
          residualGroupAfterClose = groupExists();
        } catch (failure) {
          cleanupErrors.push(String(failure));
          error ??= "owned group state unknown at direct close";
        }
        try {
          durable(path.join(options.directory, "direct-close.json"), {
            child: { status, signal, error },
            pid: pid ?? null,
            nanos: Number(stop - start),
            closed,
            residualGroupAfterClose,
            clock: CLOCK,
          });
        } catch (failure) {
          cleanupErrors.push(`direct-close persistence: ${String(failure)}`);
        }
        resolve();
      });
    });
    child.once("error", (failure) => {
      error = failure.message;
    });
    const groupExists = (): boolean => {
      if (!pid) return false;
      if (process.platform === "win32") return !closed;
      return probeOwnedGroup(pid);
    };
    const quiescent = async (ms: number): Promise<boolean> => {
      const until = Date.now() + ms;
      do {
        if (closed && !groupExists()) return true;
        await new Promise<void>((resolve) => setTimeout(resolve, 10));
      } while (Date.now() < until);
      return closed && !groupExists();
    };
    const kill = (sent: NodeJS.Signals) => {
      if (!pid) return;
      try {
        if (process.platform === "win32") {
          if (!closed) child.kill(sent);
        } else signalOwnedGroup(pid, sent);
      } catch (failure) {
        if (!(failure instanceof Error && "code" in failure && failure.code === "ESRCH"))
          cleanupErrors.push(String(failure));
      }
    };
    let terminating: Promise<void> | undefined;
    terminate = (reason) => {
      forced ??= reason;
      terminating ??= (async () => {
        try {
          save(path.join(options.directory, "termination.json"), {
            reason: forced,
            pid: pid ?? null,
            at: Date.now(),
          });
        } catch (failure) {
          cleanupErrors.push(String(failure));
        }
        kill("SIGTERM");
        if (!(await quiescent(options.graceMs ?? 2000))) kill("SIGKILL");
        if (!(await quiescent(5000)))
          cleanupErrors.push("owned native process group did not become quiescent");
        interrupted?.();
      })();
      return terminating;
    };
    unregister = owner.register(
      "shipping-native",
      { pid: pid ?? null, command, directory: options.directory },
      terminate,
    );
    if (pid !== undefined) options.onSpawn?.(pid);
    save(path.join(options.directory, "started.json"), {
      command,
      controllerPid: process.pid,
      startedAt,
      pid: pid ?? null,
      phase: "spawned",
      capMs,
      capSelection,
      supervisor,
      workDeadlineMs: owner.budget.workDeadlineMs,
      raw: {
        stdout: stdoutPath,
        stderr: stderrPath,
        mode: "direct inherited regular-file descriptors",
      },
    });
    timer = setTimeout(() => {
      void owner.terminate("bounded owned native process-group deadline");
    }, capMs);
    outputTimer = setInterval(() => {
      try {
        if ([stdoutFd, stderrFd].some((fd) => fs.fstatSync(fd).size > 128 * 1024 * 1024))
          void owner.terminate("native raw stream exceeds original128MiB observation limit");
      } catch (failure) {
        cleanupErrors.push(String(failure));
        void owner.terminate("raw stream observation failed");
      }
    }, 50);
    await Promise.race([close, interruption]);
    if (residualGroupAfterClose)
      await owner.terminate("residual native process group after launcher close");
    await owner.settled();
    groupQuiescent = !groupExists();
  } catch (failure) {
    error = failure instanceof Error ? failure.message : String(failure);
    if (terminate) await terminate("raw-FD capture failure");
  } finally {
    clearTimeout(timer);
    clearInterval(outputTimer);
    await owner.settled();
    unregister?.();
    for (const fd of [stdoutFd, stderrFd]) {
      try {
        fs.fsyncSync(fd);
      } catch (failure) {
        cleanupErrors.push(String(failure));
      }
      try {
        fs.closeSync(fd);
      } catch (failure) {
        cleanupErrors.push(String(failure));
      }
    }
  }
  const childOutcome = { status, signal, error };
  // Actual native outcome for direct-native mode; measured mode honestly records
  // the unchanged GNU-time/timeout launcher's outcome, never an inferred signal.
  durable(path.join(options.directory, "native-outcome.json"), {
    child: childOutcome,
    closed,
    forced,
    cleanupErrors,
    groupQuiescent,
    authority: originalGnu
      ? "GNU-time/foreground-timeout launcher outcome; native signal not reconstructed"
      : "actual directly spawned native child outcome",
  });
  const stdout = fs.readFileSync(stdoutPath),
    stderr = fs.readFileSync(stderrPath);
  const outcome = {
    startedAt,
    finishedAt: new Date().toISOString(),
    command,
    supervisor,
    pid: pid ?? null,
    child: childOutcome,
    nanos: Number(stop - start),
    forced,
    closed,
    residualGroupAfterClose,
    groupQuiescent,
    cleanupErrors,
    stdoutSha256: sha(stdout),
    stderrSha256: sha(stderr),
  };
  durable(path.join(options.directory, "capture.json"), outcome);
  return { ...outcome, stdout, stderr, rss };
}
export function assertPayloadComplete(run: Awaited<ReturnType<typeof capturePayload>>): void {
  assert.equal(run.child.error, null);
  assert.equal(run.child.signal, null);
  assert.equal(run.forced, null);
  assert.equal(run.closed, true);
  assert.equal(run.groupQuiescent, true);
  assert.equal(run.residualGroupAfterClose, false);
  assert.deepEqual(run.cleanupErrors, []);
}
