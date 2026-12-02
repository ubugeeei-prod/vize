/** Owned process-group watchdog. Original child output goes straight to inherited raw files. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { writeFileSync, renameSync } from "node:fs";
import { constants } from "node:os";

const arguments_ = process.argv.slice(2);
const receiptPath = arguments_[0], deadlineText = arguments_[1], graceText = arguments_[2], argvText = arguments_[3];
assert(receiptPath && deadlineText && graceText && argvText && arguments_.length === 4);
const metadataPath = receiptPath;
const deadlineAtMs = Number(deadlineText), killGraceMs = Number(graceText);
assert(Number.isSafeInteger(deadlineAtMs) && Number.isSafeInteger(killGraceMs) && killGraceMs > 0 && killGraceMs <= 5000);
const parsed: unknown = JSON.parse(argvText);
assert(Array.isArray(parsed) && parsed.length > 0 && parsed.every((item: unknown) => typeof item === "string"));
const argv: string[] = parsed;
const executable = argv[0]; assert(executable);
const receipt = {
  state: "running", watchdogPid: process.pid, processGroup: process.pid, childPid: null as number | null,
  startedAtMs: Date.now(), deadlineAtMs, killGraceMs, timedOut: false,
  childStatus: null as number | null, childSignal: null as NodeJS.Signals | null, error: null as string | null,
};
function save(): void { const temporary = metadataPath + ".tmp"; writeFileSync(temporary, JSON.stringify(receipt, null, 2) + "\n"); renameSync(temporary, metadataPath); }
function signalGroup(signal: NodeJS.Signals): void {
  try { process.kill(-process.pid, signal); }
  catch (error: unknown) { if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) throw error; }
}
let stopping = false, finished = false;
let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
function stop(reason: string): void {
  if (stopping || finished) return;
  stopping = true;
  receipt.timedOut = true; receipt.state = reason; save();
  signalGroup("SIGTERM");
  // Keep the timer referenced even if the immediate child has already exited:
  // descendants that ignored TERM still belong to this owned process group.
  setTimeout(() => { receipt.state = "force-kill"; save(); signalGroup("SIGKILL"); }, killGraceMs);
}
process.on("SIGTERM", () => stop("external-termination"));
save();
const remaining = deadlineAtMs - Date.now();
let ownsGroup = false;
try { process.kill(-process.pid, 0); ownsGroup = true; }
catch (error: unknown) {
  receipt.state = "group-ownership-error"; receipt.error = error instanceof Error ? error.message : String(error); save(); process.exitCode = 127;
}
if (!ownsGroup) {
  // Refuse before starting any original command if the pinned runtime did not
  // create the detached group. Never signal an unverified process group.
} else if (remaining <= 0) {
  receipt.state = "deadline-before-spawn"; receipt.timedOut = true; save(); process.exitCode = 124;
} else {
  const child = spawn(executable, argv.slice(1), { cwd: process.cwd(), env: process.env, stdio: "inherit", detached: false });
  receipt.childPid = child.pid ?? null; save();
  deadlineTimer = setTimeout(() => stop("absolute-deadline"), remaining);
  child.on("error", (error: Error) => {
    if (deadlineTimer) clearTimeout(deadlineTimer);
    finished = true; receipt.state = "spawn-error"; receipt.error = error.message; save(); process.exitCode = 127;
  });
  child.on("close", (status: number | null, signal: NodeJS.Signals | null) => {
    if (finished) return;
    receipt.childStatus = status; receipt.childSignal = signal;
    if (stopping) { save(); return; }
    finished = true; if (deadlineTimer) clearTimeout(deadlineTimer);
    receipt.state = "completed"; save();
    process.exitCode = status ?? (128 + (signal === null ? 0 : constants.signals[signal] ?? 0));
  });
}
