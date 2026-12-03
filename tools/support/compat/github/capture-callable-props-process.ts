/** Raw descriptors/direct status precede bounded group cleanup, hashes and interpretation. */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import {
  decodeUtf8,
  fileIdentity,
  readBounded,
  requireThat,
  save,
} from "./capture-callable-props-source.ts";

export interface CaptureDeadline {
  readonly epochMs: number;
  remainingMs(): number;
}
export function captureDeadline(callerEpochMs: number): CaptureDeadline {
  const wall = Date.now(),
    monotonic = performance.now();
  requireThat(
    Number.isSafeInteger(callerEpochMs) && callerEpochMs > wall,
    "caller-deadline-required",
  );
  const epochMs = Math.min(callerEpochMs, wall + 900_000);
  return { epochMs, remainingMs: () => epochMs - wall - (performance.now() - monotonic) };
}
export function supervisedCommand(
  command: string,
  args: readonly string[],
  seconds: number,
): string[] {
  requireThat(
    Number.isInteger(seconds) && seconds >= 1 && seconds <= 330,
    "invalid-process-deadline",
  );
  return supervisedMilliseconds(command, args, seconds * 1_000);
}
function supervisedMilliseconds(
  command: string,
  args: readonly string[],
  milliseconds: number,
): string[] {
  requireThat(
    Number.isInteger(milliseconds) && milliseconds >= 1 && milliseconds <= 330_000,
    "invalid-process-millisecond-bound",
  );
  return [
    "/usr/bin/prlimit",
    "--fsize=33554432:33554432",
    "--",
    "/usr/bin/timeout",
    "--signal=TERM",
    "--kill-after=3s",
    `${milliseconds / 1_000}s`,
    command,
    ...args,
  ];
}
export async function captureOwnedCommand(options: {
  command: string;
  args: readonly string[];
  seconds: number;
  cwd: string;
  directory: string;
  env: NodeJS.ProcessEnv;
  deadline: CaptureDeadline;
}) {
  requireThat(process.platform === "linux", "owned-capture-requires-linux");
  // Reserve TERM/KILL, confirmed group drain and durable status/hash/final boundaries.
  requireThat(
    Number.isInteger(options.seconds) && options.seconds >= 1 && options.seconds <= 330,
    "invalid-process-deadline",
  );
  const preparedAt = performance.now();
  const payloadBudgetMs = Math.floor(
    Math.min(options.seconds * 1_000, options.deadline.remainingMs() - 7_000),
  );
  requireThat(payloadBudgetMs >= 1, "insufficient-remaining-capture-budget");
  const payloadEndpoint = preparedAt + payloadBudgetMs;
  let argv: string[] = [];
  requireThat(!fs.existsSync(options.directory), "command-evidence-already-exists");
  fs.mkdirSync(options.directory, { recursive: true });
  const stdoutPath = path.join(options.directory, "stdout.bin"),
    stderrPath = path.join(options.directory, "stderr.bin");
  const stdout = fs.openSync(stdoutPath, "wx");
  let stderr: number;
  try {
    stderr = fs.openSync(stderrPath, "wx");
  } catch (error) {
    fs.closeSync(stdout);
    throw error;
  }
  const started = performance.now(),
    errors: { operation: string; code: string }[] = [];
  let child: ReturnType<typeof spawn> | undefined,
    interrupted: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined,
    interruptTimer: ReturnType<typeof setTimeout> | undefined;
  let finishIncomplete: (() => void) | undefined;
  const failure = (operation: string, error: unknown) => {
    const code = (error as NodeJS.ErrnoException)?.code;
    const refusal =
      error instanceof Error && /^[a-z][a-z0-9-]{1,80}$/u.test(error.message)
        ? error.message
        : "unavailable";
    errors.push({ operation, code: typeof code === "string" ? code : refusal });
  };
  const stop = (signal: NodeJS.Signals) => {
    if (!child?.pid) return;
    try {
      process.kill(-child.pid, signal);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") failure("group-kill", error);
    }
  };
  const group = (): "absent" | "alive" | "unknown" => {
    if (!child?.pid) return "absent";
    try {
      process.kill(-child.pid, 0);
      return "alive";
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ESRCH") return "absent";
      failure("group-probe", error);
      return "unknown";
    }
  };
  const signals = ["SIGHUP", "SIGINT", "SIGTERM"] as const;
  const handlers = signals.map(
    (signal) =>
      [
        signal,
        () => {
          interrupted = signal;
          stop("SIGTERM");
          if (!interruptTimer)
            interruptTimer = setTimeout(() => {
              stop("SIGKILL");
              finishIncomplete?.();
            }, 500);
        },
      ] as const,
  );
  let result: {
    status: number | null;
    signal: string | null;
    spawnError: string | null;
    directClosed: boolean;
  } = {
    status: null,
    signal: null,
    spawnError: null,
    directClosed: false,
  };
  let initialGroupState: "absent" | "alive" | "unknown" = "unknown",
    groupState: "absent" | "alive" | "unknown" = "unknown",
    primaryStatusSaved = false,
    launchAttempted = false;
  let stdoutIdentity: ReturnType<typeof fileIdentity> | null = null,
    stderrIdentity: ReturnType<typeof fileIdentity> | null = null;
  const toolIdentities: Record<string, ReturnType<typeof fileIdentity>> = {};
  try {
    try {
      result = await new Promise((resolve) => {
        // FD preparation spends this same frozen payload budget; it cannot restart it.
        const remainingMs = Math.floor(payloadEndpoint - performance.now());
        requireThat(
          remainingMs >= 1 && options.deadline.remainingMs() > 7_000,
          "payload-deadline-before-spawn",
        );
        argv = supervisedMilliseconds(options.command, options.args, remainingMs);
        requireThat(
          performance.now() < payloadEndpoint && options.deadline.remainingMs() > 7_000,
          "payload-deadline-before-spawn",
        );
        launchAttempted = true;
        child = spawn(argv[0]!, argv.slice(1), {
          cwd: options.cwd,
          env: options.env,
          detached: true,
          stdio: ["ignore", stdout, stderr],
        });
        for (const [signal, handler] of handlers) process.on(signal, handler);
        let spawnError: string | null = null;
        // A denied/failed kill must not turn a missing close into an unbounded observer.
        finishIncomplete = () => {
          resolve({ status: null, signal: null, spawnError, directClosed: false });
          child?.unref();
        };
        timer = setTimeout(
          () => {
            stop("SIGKILL");
            finishIncomplete?.();
          },
          Math.max(
            0,
            Math.min(
              payloadEndpoint + 4_000 - performance.now(),
              options.deadline.remainingMs() - 3_000,
            ),
          ),
        );
        child.on("error", (error) => {
          spawnError = (error as NodeJS.ErrnoException).code ?? "spawn-error";
        });
        child.on("close", (status, signal) =>
          resolve({ status, signal, spawnError, directClosed: true }),
        );
      });
    } catch (error) {
      result.spawnError =
        (error as NodeJS.ErrnoException).code ??
        (launchAttempted ? "spawn-error" : "admission-refused");
      failure(launchAttempted ? "spawn" : "spawn-admission", error);
    }
    // This minimal direct result precedes group probes, tool access and raw hashing.
    try {
      save(path.join(options.directory, "direct-status.json"), {
        command: options.command,
        args: options.args,
        supervisor: argv,
        pid: child?.pid ?? null,
        ...result,
        interrupted,
        cleanup: "pending",
        deadlineEpochMs: options.deadline.epochMs,
        payloadEndpointMonotonicMs: payloadEndpoint,
        launchAttempted,
      });
      primaryStatusSaved = true;
    } catch (error) {
      failure("direct-status-save", error);
    }
    initialGroupState = group();
    try {
      save(path.join(options.directory, "group-at-close.json"), {
        initialGroupState,
        pid: child?.pid ?? null,
        primaryStatusSaved,
      });
    } catch (error) {
      failure("group-at-close-save", error);
    }
    groupState = initialGroupState;
    if (groupState !== "absent") {
      stop("SIGKILL");
      const drainUntil = Math.min(
        performance.now() + 2_000,
        performance.now() + Math.max(0, options.deadline.remainingMs() - 2_000),
      );
      while (groupState !== "absent" && performance.now() < drainUntil) {
        await new Promise((resolve) => setTimeout(resolve, 25));
        groupState = group();
      }
    }
    // Never hash/decode raw bytes while residual writers are alive or unconfirmed.
    if (groupState === "absent" && primaryStatusSaved && result.directClosed) {
      for (const [name, fd] of [
        ["stdout", stdout],
        ["stderr", stderr],
      ] as const) {
        try {
          fs.fsyncSync(fd);
        } catch (error) {
          failure("raw-fsync-" + name, error);
        }
      }
      if (options.deadline.remainingMs() > 1_000 && errors.length === 0) {
        try {
          stdoutIdentity = fileIdentity(stdoutPath);
          stderrIdentity = fileIdentity(stderrPath);
        } catch (error) {
          failure("raw-identity", error);
        }
        for (const file of ["/usr/bin/prlimit", "/usr/bin/timeout"]) {
          try {
            toolIdentities[file] = fileIdentity(fs.realpathSync(file));
          } catch (error) {
            failure("tool-identity", error);
          }
        }
      } else errors.push({ operation: "raw-finalization", code: "deadline-or-cleanup-incomplete" });
    }
  } catch (error) {
    failure("process-observation", error);
    stop("SIGKILL");
  } finally {
    if (timer) clearTimeout(timer);
    if (interruptTimer) clearTimeout(interruptTimer);
    for (const [signal, handler] of handlers) process.removeListener(signal, handler);
    for (const fd of [stdout, stderr])
      try {
        fs.closeSync(fd);
      } catch (error) {
        failure("raw-close", error);
      }
  }
  const rawStable =
    primaryStatusSaved &&
    result.directClosed &&
    groupState === "absent" &&
    errors.length === 0 &&
    stdoutIdentity !== null &&
    stderrIdentity !== null;
  const receipt = {
    command: options.command,
    args: options.args,
    supervisor: argv,
    cwd: options.cwd,
    pid: child?.pid ?? null,
    platform: process.platform,
    nodeVersion: process.version,
    tools: toolIdentities,
    environment: Object.fromEntries(
      [
        "COHORT",
        "NEXTEST_PROFILE",
        "GITHUB_SHA",
        "GITHUB_RUN_ID",
        "GITHUB_RUN_ATTEMPT",
        "INSTA_UPDATE",
        "INSTA_FORCE_PASS",
        "UPDATE_SNAPSHOTS",
        "VIZE_GOLDEN_CAPTURE",
        "VIZE_LOOSE_LISTENER_PACKET_DIR",
        "VIZE_TEMPLATE_EMIT_TS40_CAPTURE",
        "VIZE_TEST_REQUIRE_TSGO",
        "VIZE_TEST_DISABLE_TSGO",
        "VIZE_BIN",
        "CORSA_BIN",
      ].map((key) => [key, options.env[key] ?? null]),
    ),
    ...result,
    interrupted,
    initialGroupState,
    groupState,
    groupRemained: initialGroupState !== "absent" || groupState !== "absent",
    rawStable,
    primaryStatusSaved,
    payloadEndpointMonotonicMs: payloadEndpoint,
    launchAttempted,
    deadlineEpochMs: options.deadline.epochMs,
    deadlineExceeded: options.deadline.remainingMs() <= 0,
    elapsedMs: performance.now() - started,
    stdout: stdoutIdentity,
    stderr: stderrIdentity,
    errors,
  };
  save(path.join(options.directory, "status.json"), receipt);
  return { receipt, stdoutPath, stderrPath };
}
export function decodeSavedStdout(
  observation: Awaited<ReturnType<typeof captureOwnedCommand>>,
): string {
  requireThat(
    fs.existsSync(path.join(path.dirname(observation.stdoutPath), "status.json")),
    "status-before-decode-required",
  );
  requireThat(
    observation.receipt.rawStable &&
      !observation.receipt.deadlineExceeded &&
      !observation.receipt.spawnError &&
      !observation.receipt.signal &&
      !observation.receipt.interrupted &&
      !observation.receipt.groupRemained,
    "incomplete-owned-process",
  );
  return decodeUtf8(readBounded(observation.stdoutPath));
}
