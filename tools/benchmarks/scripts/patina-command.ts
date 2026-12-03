/** Retain child bytes and exit metadata before strict output decoding. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { closeSync, cpSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, readlinkSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sha256, writeJson } from "./patina-profile-support.ts";

export interface CommandEvidence {
  label: string; argv: string[]; cwd: string;
  status: number | null; signal: string | null; error: string | null;
  stdoutBytes: number; stderrBytes: number; stdoutSha256: string; stderrSha256: string;
  state: string; startedAtMs: number; finishedAtMs: number | null; deadlineAtMs: number; timedOut: boolean;
  watchdog: { pid: number | null; status: number | null; signal: string | null; error: string | null; metadata: unknown; groupCleanupAttempted: boolean };
}

export interface OutputSpec { source: string; name: string }
export interface CapturedOutput {
  source: string; retained: string; available: boolean; kind: string;
  files: { path: string; kind: string; bytes: number; sha256: string }[];
  error: string | null;
}

/** Copy every available output before interpreting any output's contents. */
export function captureProcessOutputs(directory: string, label: string, outputs: readonly OutputSpec[]): CapturedOutput[] {
  const destination = join(directory, `${label}-outputs`);
  mkdirSync(destination, { recursive: true });
  const captured: CapturedOutput[] = [];
  const failures: unknown[] = [];
  for (const output of outputs) {
    const retained = join(destination, output.name);
    const row: CapturedOutput = { source: output.source, retained, available: false, kind: "missing", files: [], error: null };
    captured.push(row);
    try {
      const metadata = lstatSync(output.source, { throwIfNoEntry: false });
      row.available = metadata !== undefined;
      if (metadata !== undefined) {
        row.kind = metadata.isDirectory() ? "directory" : metadata.isFile() ? "file" : metadata.isSymbolicLink() ? "symlink" : "other";
        cpSync(output.source, retained, { recursive: true, dereference: false, verbatimSymlinks: true, errorOnExist: true, force: false });
        const collect = (path: string, relative: string): void => {
          const stat = lstatSync(path);
          if (stat.isDirectory()) {
            for (const child of readdirSync(path).sort()) collect(join(path, child), relative ? `${relative}/${child}` : child);
          } else if (stat.isFile() || stat.isSymbolicLink()) {
            const bytes = stat.isSymbolicLink() ? readlinkSync(path, { encoding: "buffer" }) : readFileSync(path);
            row.files.push({ path: relative, kind: stat.isSymbolicLink() ? "symlink" : "file", bytes: bytes.byteLength, sha256: sha256(bytes) });
          }
        };
        collect(retained, "");
      }
    } catch (error: unknown) {
      row.error = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      failures.push(error);
    }
    try { writeJson(join(destination, "outputs.json"), captured, true); }
    catch (error: unknown) { failures.push(error); }
  }
  if (failures.length > 0) throw new AggregateError(failures, "failed to retain every produced output after attempting all outputs");
  return captured;
}

export function assertFreshTarget(target: string): void {
  assert(!existsSync(target), `target directory must be absent before a clean build: ${target}`);
}

function atomicJson(path: string, value: unknown): void {
  const temporary = path + ".tmp";
  writeFileSync(temporary, JSON.stringify(value, null, 2) + "\n"); renameSync(temporary, path);
}

export function retainedCommand(
  directory: string, label: string, argv: readonly string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; deadlineAtMs: number; killGraceMs?: number },
  save: (record: CommandEvidence) => void,
  capture?: (record: CommandEvidence) => void,
): { status: number | null; stdout: string; stderr: string } {
  assert(/^[a-zA-Z0-9._-]+$/.test(label), "unsafe evidence label");
  assert(process.platform !== "win32", "qualification watchdogs require owned POSIX process groups");
  const executable = argv[0]; assert(executable);
  const killGraceMs = options.killGraceMs ?? 2000;
  assert(Number.isSafeInteger(options.deadlineAtMs));
  assert(Number.isSafeInteger(killGraceMs) && killGraceMs > 0 && killGraceMs <= 5000);
  const stdoutPath = join(directory, label + ".stdout.bin"), stderrPath = join(directory, label + ".stderr.bin");
  const commandPath = join(directory, label + ".command.json"), watchdogPath = join(directory, label + ".watchdog.json");
  const stdoutFd = openSync(stdoutPath, "wx");
  let stderrFd: number;
  try { stderrFd = openSync(stderrPath, "wx"); }
  catch (error: unknown) { closeSync(stdoutFd); throw error; }
  const record: CommandEvidence = {
    label, argv: [...argv], cwd: options.cwd, status: null, signal: null, error: null,
    stdoutBytes: 0, stderrBytes: 0, stdoutSha256: sha256(Buffer.alloc(0)), stderrSha256: sha256(Buffer.alloc(0)),
    state: "running", startedAtMs: Date.now(), finishedAtMs: null, deadlineAtMs: options.deadlineAtMs, timedOut: false,
    watchdog: { pid: null, status: null, signal: null, error: null, metadata: null, groupCleanupAttempted: false },
  };
  atomicJson(commandPath, record);
  try {
    const remaining = options.deadlineAtMs - Date.now();
    if (remaining <= 0) {
      record.timedOut = true; record.error = "absolute qualification work deadline expired before launch";
    } else {
      const worker = fileURLToPath(new URL("./patina-command-worker.ts", import.meta.url));
      const child = spawnSync(process.execPath, [worker, watchdogPath, String(options.deadlineAtMs), String(killGraceMs), JSON.stringify(argv)], {
        cwd: options.cwd, env: options.env, stdio: ["ignore", stdoutFd, stderrFd],
        timeout: remaining + killGraceMs + 2500, killSignal: "SIGKILL",
      });
      record.watchdog = { pid: child.pid ?? null, status: child.status, signal: child.signal,
        error: child.error?.message ?? null, metadata: null, groupCleanupAttempted: false };
      let metadata: Record<string, unknown> | null = null;
      if (existsSync(watchdogPath)) {
        const raw: unknown = JSON.parse(readFileSync(watchdogPath, "utf8"));
        assert(raw !== null && typeof raw === "object" && !Array.isArray(raw)); metadata = raw as Record<string, unknown>;
        record.watchdog.metadata = metadata;
      }
      record.timedOut = metadata?.timedOut === true || child.error?.message.includes("ETIMEDOUT") === true;
      const childStatus = metadata?.childStatus, childSignal = metadata?.childSignal, childError = metadata?.error;
      assert(childStatus === undefined || childStatus === null || typeof childStatus === "number");
      assert(childSignal === undefined || childSignal === null || typeof childSignal === "string");
      assert(childError === undefined || childError === null || typeof childError === "string");
      record.status = record.timedOut ? null : metadata !== null && "childStatus" in metadata ? childStatus ?? null : child.status;
      record.signal = record.timedOut ? child.signal ?? childSignal ?? null : childSignal ?? child.signal;
      record.error = childError ?? child.error?.message ?? (metadata === null ? "watchdog did not produce a started receipt" : null);
      if (!record.timedOut && metadata !== null && metadata.state !== "completed" && metadata.state !== "spawn-error") {
        record.error ??= "watchdog did not publish a terminal child status"; record.status = null;
      }
      if (metadata?.outputsStable !== true || metadata.error !== null || metadata.residualDescendants === true) {
        record.error ??= "original command output did not reach a clean process-group end"; record.status = null;
      }
      if (!record.timedOut && record.error === null && (metadata === null || child.status !== metadata.guardianStatus || child.signal !== null || metadata.guardianSignal !== null || typeof childStatus !== "number" || metadata.guardianStatus !== childStatus || childSignal !== null)) {
        record.error = "watchdog and guardian did not preserve the original command's exit status";
        record.status = null;
      }
      if (record.timedOut || child.error || child.signal || metadata?.outputsStable !== true) {
        const group = metadata?.processGroup;
        if (typeof group === "number" && Number.isSafeInteger(group) && group > 1 && metadata?.watchdogPid === child.pid && metadata.guardianPid === group) {
          record.watchdog.groupCleanupAttempted = true;
          try { process.kill(-group, "SIGKILL"); }
          catch (error: unknown) { if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) throw error; }
          const cleanupUntil = Date.now() + 1000;
          let alive = true;
          while (alive) {
            try { process.kill(-group, 0); }
            catch (error: unknown) {
              if (error instanceof Error && "code" in error && error.code === "ESRCH") alive = false;
              else throw error;
            }
            if (!alive || Date.now() >= cleanupUntil) break;
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
          }
          metadata.ownerCleanupGroupGone = !alive;
          if (alive) record.error ??= "owned process group remained after the owner's final cleanup budget";
        }
      }
      record.watchdog.groupCleanupAttempted ||= Array.isArray(metadata?.cleanupSignals) && metadata.cleanupSignals.length > 0;
    }
  } catch (error: unknown) {
    record.error = error instanceof Error ? error.message : String(error);
  } finally { closeSync(stdoutFd); closeSync(stderrFd); }
  const stdout = readFileSync(stdoutPath), stderr = readFileSync(stderrPath);
  const stable = record.watchdog.metadata !== null && typeof record.watchdog.metadata === "object" && "outputsStable" in record.watchdog.metadata && record.watchdog.metadata.outputsStable === true;
  record.state = stable ? "completed" : "incomplete"; record.finishedAtMs = Date.now();
  record.stdoutBytes = stdout.byteLength; record.stderrBytes = stderr.byteLength;
  record.stdoutSha256 = sha256(stdout); record.stderrSha256 = sha256(stderr);
  atomicJson(commandPath, record); save(record);
  const captureFailures: unknown[] = [];
  try { capture?.(record); } catch (error: unknown) { captureFailures.push(error); }
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let decoded: { status: number | null; stdout: string; stderr: string };
  try { decoded = { status: record.status, stdout: decoder.decode(stdout), stderr: decoder.decode(stderr) }; }
  catch (error: unknown) {
    if (captureFailures.length > 0) throw new AggregateError([error, ...captureFailures], "command transport failed and output capture also failed");
    throw error;
  }
  if (captureFailures.length > 0) {
    const commandFailure = record.error !== null ? new Error(record.error) : (record.status !== 0 ? new Error(label + ": command exited with status " + record.status + ", signal " + record.signal) : null);
    throw new AggregateError(commandFailure === null ? captureFailures : [commandFailure, ...captureFailures], "process output capture failed");
  }
  return decoded;
}
