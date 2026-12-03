/** Synchronous caller, typed async guardian, payload-only monotonic clock and bounded group proof. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseGnuTime } from "../pr-performance-observation-evidence.ts";
import { object, sha } from "./schema.ts";
import { requireLaunchBudget, workDeadlineMs } from "./work-budget.ts";
import { PAYLOAD_CLOCK_ID, type GroupResult } from "./owned-process-group.ts";
import { PAYLOAD_CLOCK, type GuardianRequest } from "./retained-process-guardian.ts";
import { strictUtf8 } from "./raw-bytes.ts";

export interface CaptureProcessOptions {
  command: string[];
  supervisor: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  rawDir: string;
  stdoutFile: string;
  stderrFile: string;
  rssFile?: string;
  nativeOutcomeFile?: string;
  observerTimeoutMs: number;
  phase: string;
  payloadKind?: "original-cli" | "preflight-wrapper";
}
export interface CapturedProcess {
  status: number | null;
  signal: NodeJS.Signals | null;
  error: string | null;
  elapsedNs: number;
  stdout: Buffer;
  stderr: Buffer;
  stdoutSha256: string;
  stderrSha256: string;
  maxRssBytes?: number;
  nativeOutcomePath: string;
  captureReceiptPath: string;
  guardianResultPath: string;
  guardianLauncherPath: string;
}
export class RetainedProcessCaptureFailure extends Error {
  readonly rawDir: string;
  readonly nativeOutcomePath: string;
  readonly stage: string;
  constructor(message: string, rawDir: string, nativeOutcomePath: string, stage: string) {
    super(message);
    this.name = "RetainedProcessCaptureFailure";
    this.rawDir = rawDir;
    this.nativeOutcomePath = nativeOutcomePath;
    this.stage = stage;
  }
}
function save(path: string, value: unknown): void {
  const fd = openSync(path, "wx", 0o600);
  try {
    writeFileSync(fd, `${JSON.stringify(value, null, 2)}\n`);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
function groupResult(path: string, timeoutMs: number): GroupResult {
  const value: unknown = JSON.parse(readFileSync(path, "utf8"));
  object(value, "guardian group result missing");
  assert.equal(value.schema, 1);
  assert.equal(value.clockId, PAYLOAD_CLOCK_ID);
  assert.equal(value.timeoutMs, timeoutMs);
  assert(value.status === null || Number.isSafeInteger(value.status));
  assert(value.signal === null || typeof value.signal === "string");
  assert(value.error === null || typeof value.error === "string");
  assert(value.nativeError === null || typeof value.nativeError === "string");
  assert(value.pid === null || (Number.isSafeInteger(value.pid) && Number(value.pid) > 1));
  assert.equal(value.cleanupReserveMs, Math.min(2000, Math.floor(timeoutMs / 4)));
  assert.equal(value.executionTimeoutMs, timeoutMs - Number(value.cleanupReserveMs));
  assert(typeof value.directClosed === "boolean");
  assert(
    value.elapsedNs === null ||
      (Number.isSafeInteger(value.elapsedNs) && Number(value.elapsedNs) > 0),
  );
  object(value.finalization, "guardian finalization missing");
  object(value.hookErrors, "guardian hook results missing");
  assert(
    typeof value.finalization.confirmed === "boolean" &&
      typeof value.finalization.killAttempted === "boolean",
  );
  assert(
    value.finalization.residualAtClose === null ||
      typeof value.finalization.residualAtClose === "boolean",
  );
  assert(value.finalization.error === null || typeof value.finalization.error === "string");
  assert.equal(value.residualAtClose, value.finalization.residualAtClose);
  for (const hook of ["onSpawn", "onDirectClose"])
    assert(value.hookErrors[hook] === null || typeof value.hookErrors[hook] === "string");
  return value as unknown as GroupResult;
}

export function requireGuardianAdmission(
  launcherStatus: number | null,
  group: GroupResult,
): asserts group is GroupResult & { directClosed: true; elapsedNs: number } {
  assert.equal(
    launcherStatus,
    0,
    "guardian launcher did not exit cleanly; original roots must remain",
  );
  assert.equal(group.error, null, "guardian payload transport refused; original roots must remain");
  assert(
    group.directClosed && group.elapsedNs !== null,
    "direct close/clock unknown; original roots must remain",
  );
  assert(
    group.finalization.confirmed &&
      group.finalization.residualAtClose === false &&
      group.finalization.error === null,
    "residual or unknown owned group; original roots must remain",
  );
  assert(
    group.hookErrors.onSpawn === null && group.hookErrors.onDirectClose === null,
    "guardian persistence hook refused",
  );
}

export function captureProcessWithFiles(options: CaptureProcessOptions): CapturedProcess {
  mkdirSync(options.rawDir, { recursive: true });
  const nativeOutcomePath =
      options.nativeOutcomeFile ?? join(options.rawDir, "native-outcome.json"),
    captureReceiptPath = join(options.rawDir, "process-capture.json");
  const guardianResultPath = join(options.rawDir, "guardian-group-result.json"),
    guardianLauncherPath = join(options.rawDir, "guardian-launcher.json"),
    spawnedPath = join(options.rawDir, "payload-spawn.json");
  const descriptors: number[] = [];
  let stage = "deadline-admission";
  try {
    requireLaunchBudget(options.observerTimeoutMs, options.phase);
    const payloadKind = options.payloadKind ?? "original-cli";
    assert(
      !Object.keys(options.env).some(
        (key) =>
          (key.startsWith("TSRX_OBSERVER_") &&
            !(
              payloadKind === "preflight-wrapper" &&
              key === "TSRX_OBSERVER_WORK_DEADLINE_MS" &&
              options.env[key] === String(workDeadlineMs())
            )) ||
          (payloadKind !== "preflight-wrapper" && key.startsWith("VIZE_PREFLIGHT_")),
      ),
      "observer control variables cannot enter original payload environment",
    );
    const startupReserveMs = Math.min(10000, Math.floor(options.observerTimeoutMs / 4)),
      payloadBudgetMs = options.observerTimeoutMs - startupReserveMs;
    const requestPath = join(options.rawDir, "guardian-request.json");
    const request: GuardianRequest = {
      schema: 1,
      payloadKind,
      phase: options.phase,
      command: [...options.command],
      supervisor: [...options.supervisor],
      cwd: options.cwd,
      env: Object.fromEntries(
        Object.entries(options.env).filter((entry) => entry[1] !== undefined),
      ),
      stdoutFile: options.stdoutFile,
      stderrFile: options.stderrFile,
      rssFile: options.rssFile ?? null,
      nativeOutcomePath,
      groupResultPath: guardianResultPath,
      spawnedPath,
      payloadBudgetMs,
      parentObserverMs: options.observerTimeoutMs,
      workDeadlineMs: workDeadlineMs(),
    };
    save(requestPath, request);
    const launcher = [
      process.execPath,
      fileURLToPath(new URL("./retained-process-guardian.ts", import.meta.url)),
      requestPath,
    ];
    const launcherEnv: NodeJS.ProcessEnv = { LANG: "C", LC_ALL: "C" };
    for (const name of ["PATH", "HOME"])
      if (process.env[name] !== undefined) launcherEnv[name] = process.env[name];
    save(join(options.rawDir, "launch-intent.json"), {
      ...request,
      guardianLauncher: launcher,
      guardianEnvironment: launcherEnv,
      startupReserveMs,
      clock: PAYLOAD_CLOCK,
    });
    const guardianStdout = join(options.rawDir, "guardian-stdout.bin"),
      guardianStderr = join(options.rawDir, "guardian-stderr.bin");
    const stdoutFd = openSync(guardianStdout, "wx", 0o600);
    descriptors.push(stdoutFd);
    const stderrFd = openSync(guardianStderr, "wx", 0o600);
    descriptors.push(stderrFd);
    stage = "guardian-launch";
    const started = process.hrtime.bigint();
    const child = spawnSync(launcher[0]!, launcher.slice(1), {
      cwd: options.cwd,
      env: launcherEnv,
      stdio: ["ignore", stdoutFd, stderrFd],
      timeout: options.observerTimeoutMs,
      killSignal: "SIGKILL",
    });
    // Parent wall is diagnostic only. It is never substituted for payload elapsedNs.
    let launcherPersistenceError: unknown;
    try {
      save(guardianLauncherPath, {
        schema: 1,
        command: launcher,
        environment: launcherEnv,
        observerTimeoutMs: options.observerTimeoutMs,
        parentElapsedNs: Number(process.hrtime.bigint() - started),
        status: child.status,
        signal: child.signal,
        error: child.error?.message ?? null,
        stdoutFile: guardianStdout,
        stderrFile: guardianStderr,
        clock: PAYLOAD_CLOCK,
      });
    } catch (caught: unknown) {
      launcherPersistenceError = caught;
    }
    stage = "group-finalization-admission";
    let group: GroupResult & { directClosed: true; elapsedNs: number };
    try {
      assert(!child.error && !child.signal, child.error?.message ?? "guardian did not finish");
      assert(existsSync(guardianResultPath), "guardian did not finish a group result");
      if (launcherPersistenceError) throw launcherPersistenceError;
      for (const fd of descriptors) fsyncSync(fd);
      const terminal = groupResult(guardianResultPath, payloadBudgetMs);
      requireGuardianAdmission(child.status, terminal);
      group = terminal;
    } catch (error: unknown) {
      // A saved PID is historical data, never proof of live ownership after guardian return.
      // Only the guardian's live ChildProcess may authorize its independent group drain.
      try {
        save(join(options.rawDir, "guardian-fallback-refusal.json"), {
          schema: 1,
          qualified: false,
          admission: "HOLD",
          ownership: "UNKNOWN",
          signalAttempted: false,
          spawnedPath,
          guardianResultPath,
          nativeOutcomePath,
          refusal: error instanceof Error ? error.message : String(error),
        });
      } catch (persistence: unknown) {
        throw new AggregateError(
          [error, persistence],
          "guardian admission and refusal persistence failed",
        );
      }
      throw error;
    }
    stage = "read-retained-raw-buffers";
    for (const path of [
      options.stdoutFile,
      options.stderrFile,
      ...(options.rssFile ? [options.rssFile] : []),
    ])
      assert(
        statSync(path).size <= 128 * 1024 * 1024,
        "oversized raw file retained without decoding",
      );
    const stdout = readFileSync(options.stdoutFile),
      stderr = readFileSync(options.stderrFile);
    const result: CapturedProcess = {
      status: group.status,
      signal: group.signal,
      error: group.error,
      elapsedNs: group.elapsedNs,
      stdout,
      stderr,
      stdoutSha256: sha(stdout),
      stderrSha256: sha(stderr),
      nativeOutcomePath,
      captureReceiptPath,
      guardianResultPath,
      guardianLauncherPath,
    };
    let rss: { path: string; bytes: number; sha256: string; maxRssBytes: number | null } | null =
      null;
    if (options.rssFile) {
      const bytes = readFileSync(options.rssFile);
      stage = "decode-retained-rss";
      const text = strictUtf8(bytes),
        maximum = parseGnuTime(text);
      rss = {
        path: options.rssFile,
        bytes: bytes.byteLength,
        sha256: sha(bytes),
        maxRssBytes: maximum,
      };
      if (maximum !== null) result.maxRssBytes = maximum;
      save(join(options.rawDir, "rss-capture.json"), rss);
      assert.equal(
        text.split("Maximum resident set size (kbytes):").length,
        2,
        "ambiguous retained RSS evidence",
      );
      assert(maximum !== null && maximum > 0, "retained RSS observation missing");
    }
    stage = "persist-capture-receipt";
    const direct: unknown = JSON.parse(readFileSync(nativeOutcomePath, "utf8"));
    object(direct, "direct outcome missing");
    save(captureReceiptPath, {
      ...direct,
      guardianLauncherPath,
      guardianResultPath,
      group,
      stdout: { path: options.stdoutFile, bytes: stdout.byteLength, sha256: result.stdoutSha256 },
      stderr: { path: options.stderrFile, bytes: stderr.byteLength, sha256: result.stderrSha256 },
      rss,
    });
    return result;
  } catch (error: unknown) {
    throw new RetainedProcessCaptureFailure(
      error instanceof Error ? error.message : String(error),
      options.rawDir,
      nativeOutcomePath,
      stage,
    );
  } finally {
    for (const fd of descriptors) closeSync(fd);
  }
}
