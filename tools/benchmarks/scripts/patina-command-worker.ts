/** Independent watchdog, outside the original command's owned process group. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { fileURLToPath } from "node:url";

const arguments_ = process.argv.slice(2);
const receiptArgument = arguments_[0], deadlineText = arguments_[1], graceText = arguments_[2], argvText = arguments_[3];
assert(receiptArgument && deadlineText && graceText && argvText && arguments_.length === 4);
const receiptPath = receiptArgument;
const deadlineAtMs = Number(deadlineText), killGraceMs = Number(graceText);
assert(Number.isSafeInteger(deadlineAtMs) && Number.isSafeInteger(killGraceMs) && killGraceMs > 0 && killGraceMs <= 5000);
const parsed: unknown = JSON.parse(argvText);
assert(Array.isArray(parsed) && parsed.length > 0 && parsed.every((item: unknown) => typeof item === "string"));
const argv: string[] = parsed; assert(argv[0]);
const guardianPath = receiptPath + ".child.json";
const receipt = {
  state: "running", watchdogPid: process.pid, processGroup: null as number | null, guardianPid: null as number | null, childPid: null as number | null,
  startedAtMs: Date.now(), deadlineAtMs, killGraceMs, timedOut: false, residualDescendants: false, outputsStable: false,
  childStatus: null as number | null, childSignal: null as NodeJS.Signals | null, error: null as string | null,
  guardianStatus: null as number | null, guardianSignal: null as NodeJS.Signals | null, cleanupSignals: [] as string[],
};
const save = (): void => { const path = receiptPath + ".tmp"; writeFileSync(path, JSON.stringify(receipt, null, 2) + "\n"); renameSync(path, receiptPath); };
function groupAlive(): boolean {
  const group = receipt.processGroup; if (group === null) return false;
  try { process.kill(-group, 0); return true; }
  catch (error: unknown) { if (error instanceof Error && "code" in error && error.code === "ESRCH") return false; throw error; }
}
function signalGroup(signal: NodeJS.Signals): void {
  const group = receipt.processGroup; if (group === null) return;
  try { process.kill(-group, signal); receipt.cleanupSignals.push(signal); }
  catch (error: unknown) { if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) throw error; }
}
function readChild(): void {
  if (!existsSync(guardianPath)) return;
  const value: unknown = JSON.parse(readFileSync(guardianPath, "utf8"));
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
  const row = value as Record<string, unknown>;
  assert(row.childPid === null || typeof row.childPid === "number"); assert(row.childStatus === null || typeof row.childStatus === "number");
  assert(row.childSignal === null || typeof row.childSignal === "string"); assert(row.error === null || typeof row.error === "string");
  receipt.childPid = row.childPid; receipt.childStatus = row.childStatus; receipt.childSignal = row.childSignal as NodeJS.Signals | null;
  receipt.error ??= row.error;
}
let finished = false, stopping = false, guardianClosed = false;
let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
const finish = (state: string, exitCode: number): void => {
  if (finished) return;
  finished = true; if (deadlineTimer) clearTimeout(deadlineTimer);
  readChild(); receipt.state = state; receipt.outputsStable = !groupAlive(); save(); process.exitCode = exitCode;
};
function drain(reason: string): void {
  if (finished || stopping) return;
  stopping = true; receipt.state = reason; save();
  signalGroup("SIGTERM");
  const forceAt = Date.now() + killGraceMs, stopAt = forceAt + 1000;
  const poll = (): void => {
    if (!groupAlive()) { finish(reason, receipt.timedOut ? 124 : 125); return; }
    if (Date.now() >= forceAt) signalGroup("SIGKILL");
    if (Date.now() >= stopAt) { receipt.error ??= "owned process group did not disappear within cleanup budget"; finish("cleanup-incomplete", 125); return; }
    setTimeout(poll, 20);
  };
  poll();
}
process.on("SIGTERM", () => { receipt.timedOut = true; drain("external-termination"); });
save();
const remaining = deadlineAtMs - Date.now();
if (remaining <= 0) { receipt.timedOut = true; finish("deadline-before-spawn", 124); }
else {
  const guardian = spawn(process.execPath, [fileURLToPath(new URL("./patina-command-child.ts", import.meta.url)), guardianPath, JSON.stringify(argv)], {
    cwd: process.cwd(), env: process.env, stdio: ["pipe", "inherit", "inherit"], detached: true,
  });
  receipt.guardianPid = guardian.pid ?? null; receipt.processGroup = guardian.pid ?? null;
  // Persist the cleanup target before allowing any original command to run.
  save();
  guardian.stdin?.on("error", (error: Error) => { receipt.error ??= error.message; save(); });
  guardian.on("spawn", () => { guardian.stdin?.end("start\n"); });
  deadlineTimer = setTimeout(() => { receipt.timedOut = true; drain("absolute-deadline"); }, remaining);
  guardian.on("error", (error: Error) => { receipt.error = error.message; finish("guardian-spawn-error", 127); });
  guardian.on("close", (status: number | null, signal: NodeJS.Signals | null) => {
    guardianClosed = true; receipt.guardianStatus = status; receipt.guardianSignal = signal; readChild();
    if (stopping) { save(); return; }
    if (groupAlive()) {
      receipt.residualDescendants = true; receipt.error ??= "direct command completed while descendants still held its process group";
      drain("residual-descendants");
    } else {
      if (receipt.childStatus === null && receipt.childSignal === null && receipt.error === null) receipt.error = "guardian closed without an original child status";
      finish("completed", receipt.error === null ? status ?? 125 : 125);
    }
  });
}
process.on("beforeExit", () => {
  if (!finished && !guardianClosed) { receipt.error ??= "watchdog exited without draining its command group"; save(); process.exitCode = 125; }
});
