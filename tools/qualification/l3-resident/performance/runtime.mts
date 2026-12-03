/** Bounded qualification child custody. Importing this module launches nothing. */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, fsyncSync, lstatSync, openSync, readFileSync, readSync, readdirSync, realpathSync, writeSync } from "node:fs";
import { isAbsolute } from "node:path";
import { integer, requireThat, string } from "./guards.mts";

export const AGGREGATE_MS = 4_500_000;
export const COMMAND_MS = 2_100_000;
export const CLEANUP_MS = 2_000;
export const RAW_STREAM_CAP = 64 * 1024 * 1024;
export const DECODE_STREAM_CAP = 16 * 1024 * 1024;
export const INSPECTION_ENV = Object.freeze({ PATH: "/usr/bin:/bin", LANG: "C", LC_ALL: "C" });
export class PerformanceBudget {
  readonly start: bigint;
  readonly clock: () => bigint;
  readonly aggregateMs: number;
  readonly commandMs: number;
  constructor(clock: () => bigint = () => process.hrtime.bigint(), aggregateMs = AGGREGATE_MS, commandMs = COMMAND_MS) {
    integer(aggregateMs, "aggregate milliseconds", 1); integer(commandMs, "command milliseconds", 1);
    requireThat(aggregateMs <= AGGREGATE_MS && commandMs <= COMMAND_MS, "qualification budget may only be narrowed");
    this.clock = clock; this.start = clock(); this.aggregateMs = aggregateMs; this.commandMs = commandMs;
  }
  remaining(): number { return this.aggregateMs - Number((this.clock() - this.start) / 1_000_000n); }
  timeout(): number { const left = this.remaining(); requireThat(left > 0, "qualification aggregate deadline exhausted"); return Math.min(this.commandMs, left); }
}
/** Timers may be delayed by synchronous retention/cleanup; observed elapsed time is authoritative. */
export function completionDeadlineRefusal(started: bigint, finished: bigint, timeoutMs: number, firstRefusal: string | null): string | null {
  integer(timeoutMs, "actual command timeout", 1); requireThat(timeoutMs <= COMMAND_MS, "frozen command timeout limit required");
  if (firstRefusal !== null) return firstRefusal;
  if (finished < started) return "monotonic command clock reversed; raw failed prefix retained";
  return finished - started > BigInt(timeoutMs) * 1_000_000n ? "frozen command deadline exceeded at completion; raw failed prefix retained" : null;
}
export class StreamCapture {
  stdout = 0;
  stderr = 0;
  stdoutRetained = 0;
  stderrRetained = 0;
  refusal: string | null = null;
  append(stream: "stdout" | "stderr", bytes: number): number {
    integer(bytes, "raw chunk bytes"); this[stream] = integer(this[stream] + bytes, "observed raw bytes");
    const retained = stream === "stdout" ? this.stdoutRetained : this.stderrRetained, accepted = Math.min(bytes, RAW_STREAM_CAP - retained);
    if (stream === "stdout") this.stdoutRetained += accepted; else this.stderrRetained += accepted;
    if (this[stream] > RAW_STREAM_CAP && this.refusal === null) this.refusal = `${stream} exceeded frozen 64MiB raw capture cap; captured bytes retained`;
    return accepted;
  }
}
export function decodeStreams(stdout: Buffer, stderr: Buffer) {
  if (stdout.length > DECODE_STREAM_CAP || stderr.length > DECODE_STREAM_CAP) return { stdout: "", stderr: "", refusal: "frozen 16MiB decoded-stream cap exceeded; raw retained" };
  const out = stdout.toString("utf8"), err = stderr.toString("utf8");
  if (!Buffer.from(out).equals(stdout) || !Buffer.from(err).equals(stderr)) return { stdout: "", stderr: "", refusal: "invalid UTF8; raw retained" };
  return { stdout: out, stderr: err, refusal: null };
}
function writeAll(fd: number, bytes: Uint8Array): void {
  let at = 0; while (at < bytes.length) { const written = writeSync(fd, bytes, at, bytes.length - at); requireThat(written > 0, "raw file made no write progress"); at += written; }
}
export function saveDurable(path: string, value: string | Uint8Array): void {
  const fd = openSync(path, "wx", 0o600); try { writeAll(fd, typeof value === "string" ? Buffer.from(value) : value); fsyncSync(fd); } finally { closeSync(fd); }
}
export function fileIdentity(path: string): { bytes: number; sha256: string } {
  const before = lstatSync(path); requireThat(before.isFile() && !before.isSymbolicLink(), "physical regular file required");
  const fd = openSync(path, "r"), hash = createHash("sha256"), buffer = Buffer.alloc(1024 * 1024); let bytes = 0;
  try { for (;;) { const length = readSync(fd, buffer, 0, buffer.length, null); if (length === 0) break; bytes += length; hash.update(buffer.subarray(0, length)); } }
  finally { closeSync(fd); }
  const after = lstatSync(path); requireThat(before.dev === after.dev && before.ino === after.ino && before.size === bytes && after.size === bytes && before.mtimeMs === after.mtimeMs && before.ctimeMs === after.ctimeMs, "physical file changed while hashing");
  return { bytes, sha256: hash.digest("hex") };
}
export function realExecutable(path: string) {
  requireThat(isAbsolute(path), "absolute executable required"); const stat = lstatSync(path);
  requireThat(stat.isFile() && !stat.isSymbolicLink() && (stat.mode & 0o111) !== 0 && realpathSync(path) === path, "real regular executable owner required");
  const identity = fileIdentity(path), fd = openSync(path, "r"), header = Buffer.alloc(Math.min(identity.bytes, 64));
  try { requireThat(readSync(fd, header, 0, header.length, 0) === header.length, "complete executable header required"); } finally { closeSync(fd); }
  return { path, realpath: path, mode: stat.mode & 0o7777, ...identity, header_hex: header.toString("hex") };
}
export function parseCpuList(text: string): number[] {
  requireThat(/^[0-9]+(?:-[0-9]+)?(?:,[0-9]+(?:-[0-9]+)?)*$/u.test(text), "closed actual CPU affinity list required");
  const cpus: number[] = [], seen = new Set<number>();
  for (const range of text.split(",")) {
    const values = range.split("-"), first = Number(values[0]), last = values.length === 1 ? first : Number(values[1]);
    integer(first); integer(last); requireThat(first <= last && last < 1_000_000, "bounded CPU range required");
    for (let cpu = first; cpu <= last; cpu++) { requireThat(!seen.has(cpu), "duplicate actual CPU affinity"); seen.add(cpu); cpus.push(cpu); }
  }
  return cpus;
}
export interface ProcIdentity { pid: number; parent: number; group: number; start: string; state: string }
export function parseProcStat(text: string): ProcIdentity {
  const close = text.lastIndexOf(") "), open = text.indexOf(" ("); requireThat(open > 0 && close > open, "actual Linux proc stat delimiters");
  const pid = Number(text.slice(0, open)), parts = text.slice(close + 2).trim().split(/\s+/u);
  integer(pid, "proc PID", 1); const state = string(parts[0], "proc state"), parent = Number(parts[1]), group = Number(parts[2]), start = string(parts[19], "proc start ticks");
  integer(parent); integer(group, "process group"); requireThat(/^[A-Za-z]$/u.test(state) && /^\d+$/u.test(start), "actual proc state/start required"); return { pid, parent, group, start, state };
}
export function descendantIdentities(rows: readonly ProcIdentity[], root: number): ProcIdentity[] {
  integer(root, "leader PID", 1); const selected = new Set([root]);
  for (;;) { const before = selected.size; for (const row of rows) if (row.group === root || selected.has(row.parent)) selected.add(row.pid); if (before === selected.size) break; }
  return rows.filter(row => row.pid !== root && selected.has(row.pid) && row.state !== "Z" && row.state !== "X");
}
function errorCode(error: unknown): string | null { return typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" ? error.code : null; }
function currentProc(pid: number): ProcIdentity | null {
  try { return parseProcStat(readFileSync(`/proc/${pid}/stat`, "utf8")); } catch (error: unknown) { if (errorCode(error) === "ENOENT" || errorCode(error) === "ESRCH") return null; throw error; }
}
function descendants(pid: number): ProcIdentity[] {
  const rows: ProcIdentity[] = [];
  for (const name of readdirSync("/proc")) if (/^[1-9][0-9]*$/u.test(name)) { const row = currentProc(Number(name)); if (row !== null) rows.push(row); }
  return descendantIdentities(rows, pid);
}
interface KillReceipt { target: number; scope: "process-group" | "observed-descendant"; start: string | null; result: "sent" | "already-exited" | "identity-changed" | "failed"; error: string | null }
function cleanup(pid: number): { receipts: KillReceipt[]; refusal: string | null } {
  const targets = descendants(pid), receipts: KillReceipt[] = []; let refusal: string | null = null;
  const send = (target: number, scope: KillReceipt["scope"], start: string | null) => {
    try { process.kill(target, "SIGKILL"); receipts.push({ target, scope, start, result: "sent", error: null }); }
    catch (error: unknown) { const gone = errorCode(error) === "ESRCH"; receipts.push({ target, scope, start, result: gone ? "already-exited" : "failed", error: gone ? null : String(error) }); if (!gone) refusal = "process-group/observed-descendant SIGKILL failed"; }
  };
  send(-pid, "process-group", null);
  for (const target of targets) {
    const current = currentProc(target.pid);
    if (current === null || current.state === "Z" || current.state === "X") receipts.push({ target: target.pid, scope: "observed-descendant", start: target.start, result: "already-exited", error: null });
    else if (current.start !== target.start) { receipts.push({ target: target.pid, scope: "observed-descendant", start: target.start, result: "identity-changed", error: null }); refusal = "descendant PID identity changed during cleanup"; }
    else send(target.pid, "observed-descendant", target.start);
  }
  return { receipts, refusal };
}
export interface CommandSpec { argv: readonly string[]; env: Readonly<Record<string, string>>; cwd: string; prefix: string }
export interface CommandOutcome {
  argv: readonly string[]; env: Readonly<Record<string, string>>; cwd: string; pid: number | null; started_ns: string; finished_ns: string;
  status: { code: number | null; signal: string | null; error: string | null }; capture_refusal: string | null;
  stdout: string; stderr: string; timeout_ms: number; cleanup: KillReceipt[];
}
/** No synchronous child wait: hard kills target the detached group and observed descendants. */
export async function runBounded(spec: CommandSpec, budget: PerformanceBudget): Promise<CommandOutcome> {
  requireThat(spec.argv.length > 0 && isAbsolute(string(spec.argv[0])) && isAbsolute(spec.cwd) && isAbsolute(spec.prefix), "absolute command/cwd/raw prefix required");
  const timeout = budget.timeout(), started = budget.clock(), remaining = budget.remaining();
  saveDurable(`${spec.prefix}.intent.json`, JSON.stringify({ ...spec, timeout_ms: timeout, remaining_budget_ms: remaining, kill_signal: "SIGKILL", cleanup_grace_ms: CLEANUP_MS, detached: true, raw_stream_cap: RAW_STREAM_CAP, decoded_stream_cap: DECODE_STREAM_CAP }));
  const out = openSync(`${spec.prefix}.stdout`, "wx", 0o600), err = openSync(`${spec.prefix}.stderr`, "wx", 0o600), capture = new StreamCapture();
  const cleanups: KillReceipt[] = []; let pid: number | null = null, code: number | null = null, signal: string | null = null, failure: string | null = null;
  await new Promise<void>((resolve) => {
    let settled = false, stopped = false, grace: ReturnType<typeof setTimeout> | undefined;
    let child: ReturnType<typeof spawn>;
    try { child = spawn(string(spec.argv[0]), [...spec.argv.slice(1)], { env: spec.env, cwd: spec.cwd, detached: true, shell: false, stdio: ["ignore", "pipe", "pipe"] }); }
    catch (error: unknown) { failure = String(error); capture.refusal = "synchronous child spawn refusal; raw prefix retained"; resolve(); return; }
    pid = child.pid ?? null;
    const finish = () => { if (!settled) { settled = true; clearTimeout(timer); if (grace !== undefined) clearTimeout(grace); resolve(); } };
    const stop = (reason: string | null) => {
      if (reason !== null && capture.refusal === null) capture.refusal = reason;
      if (stopped) return; stopped = true;
      if (pid !== null) try { const killed = cleanup(pid); cleanups.push(...killed.receipts); if (capture.refusal === null) capture.refusal = killed.refusal; } catch (error: unknown) { failure = `cleanup inspection failed: ${String(error)}`; }
      if (grace === undefined) grace = setTimeout(() => { if (capture.refusal === null) capture.refusal = "child pipes did not close after bounded SIGKILL cleanup"; child.stdout?.destroy(); child.stderr?.destroy(); finish(); }, CLEANUP_MS);
    };
    const timer = setTimeout(() => stop("frozen command deadline exceeded; raw failed prefix retained"), timeout);
    const chunk = (stream: "stdout" | "stderr", bytes: unknown) => {
      if (settled) return;
      if (!Buffer.isBuffer(bytes)) { failure = "unexpected non-buffer raw child stream"; stop(failure); return; }
      try { const accepted = capture.append(stream, bytes.length); if (accepted > 0) writeAll(stream === "stdout" ? out : err, bytes.subarray(0, accepted)); if (capture.refusal !== null) stop(capture.refusal); }
      catch (error: unknown) { failure = `raw stream retention failed: ${String(error)}`; stop(failure); }
    };
    child.stdout?.on("data", (bytes: unknown) => chunk("stdout", bytes)); child.stderr?.on("data", (bytes: unknown) => chunk("stderr", bytes));
    child.stdout?.on("error", (error: unknown) => { failure = `stdout stream failed: ${String(error)}`; stop(failure); });
    child.stderr?.on("error", (error: unknown) => { failure = `stderr stream failed: ${String(error)}`; stop(failure); });
    child.on("error", (error: unknown) => { failure = String(error); stop("child spawn failed; raw prefix retained"); });
    child.on("exit", (exitCode, exitSignal) => { code = exitCode; signal = exitSignal; stop(null); });
    child.on("close", (exitCode, exitSignal) => { code = exitCode; signal = exitSignal; finish(); });
  });
  if (pid !== null) try {
    const remaining = descendants(pid);
    if (remaining.length > 0) { if (capture.refusal === null) capture.refusal = "observed descendants remain after SIGKILL cleanup"; cleanups.push(...cleanup(pid).receipts); }
  } catch (error: unknown) { failure = `final cleanup inspection failed: ${String(error)}`; }
  try { fsyncSync(out); fsyncSync(err); } finally { closeSync(out); closeSync(err); }
  const stdoutIdentity = fileIdentity(`${spec.prefix}.stdout`), stderrIdentity = fileIdentity(`${spec.prefix}.stderr`);
  const finished = budget.clock();
  capture.refusal = completionDeadlineRefusal(started, finished, timeout, capture.refusal);
  const raw = { ...spec, pid, started_ns: started.toString(), finished_ns: finished.toString(), status: { code, signal, error: failure },
    timeout_ms: timeout, remaining_budget_ms: budget.remaining(), cleanup: cleanups, capture_refusal: capture.refusal,
    observed_bytes: { stdout: capture.stdout, stderr: capture.stderr }, prefix_bytes: { stdout: capture.stdoutRetained, stderr: capture.stderrRetained },
    truncation: capture.stdout > capture.stdoutRetained || capture.stderr > capture.stderrRetained,
    stdout: stdoutIdentity, stderr: stderrIdentity };
  saveDurable(`${spec.prefix}.completion.json`, JSON.stringify(raw));
  // Raw buffers and OS completion are durable before any UTF8 conversion or JSON parsing.
  const decoded = raw.stdout.bytes > DECODE_STREAM_CAP || raw.stderr.bytes > DECODE_STREAM_CAP
    ? { stdout: "", stderr: "", refusal: "frozen 16MiB decoded-stream cap exceeded; raw retained" }
    : decodeStreams(readFileSync(`${spec.prefix}.stdout`), readFileSync(`${spec.prefix}.stderr`));
  const receipt: CommandOutcome = { argv: spec.argv, env: spec.env, cwd: spec.cwd, pid, started_ns: raw.started_ns, finished_ns: raw.finished_ns,
    status: raw.status, timeout_ms: timeout, cleanup: cleanups, capture_refusal: capture.refusal ?? decoded.refusal, stdout: decoded.stdout, stderr: decoded.stderr };
  saveDurable(`${spec.prefix}.receipt.json`, JSON.stringify(receipt)); return receipt;
}
export function requireSuccessfulOutcome(value: CommandOutcome): void {
  requireThat(value.status.code === 0 && value.status.signal === null && value.status.error === null, "actual command failed; raw prefix and all dumps retained");
  requireThat(value.capture_refusal === null && value.pid !== null, "capture/cleanup/actual PID refusal; raw retained"); integer(value.pid, "actual process PID", 1);
  requireThat(/^\d+$/u.test(value.started_ns) && /^\d+$/u.test(value.finished_ns) && BigInt(value.finished_ns) > BigInt(value.started_ns), "actual monotonic process interval required");
  const deadline = completionDeadlineRefusal(BigInt(value.started_ns), BigInt(value.finished_ns), value.timeout_ms, null);
  requireThat(deadline === null, deadline ?? "command deadline refusal; raw retained");
}
