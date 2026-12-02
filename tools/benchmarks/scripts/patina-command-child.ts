/** A detached group guardian: no original command starts before the owner records its group. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { writeFileSync, renameSync } from "node:fs";
import { constants } from "node:os";

const [receiptArgument, argvArgument] = process.argv.slice(2);
assert(receiptArgument && argvArgument && process.argv.length === 4);
const receiptPath = receiptArgument;
const raw: unknown = JSON.parse(argvArgument);
assert(Array.isArray(raw) && raw.length > 0 && raw.every((value: unknown) => typeof value === "string"));
const argv: string[] = raw, executable = argv[0]; assert(executable);
const receipt = { state: "waiting-for-owner", guardianPid: process.pid, processGroup: process.pid,
  childPid: null as number | null, childStatus: null as number | null, childSignal: null as NodeJS.Signals | null, error: null as string | null };
const save = (): void => { const path = receiptPath + ".tmp"; writeFileSync(path, JSON.stringify(receipt, null, 2) + "\n"); renameSync(path, receiptPath); };
let started = false, input = "", failed = false;
save();
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk: string) => {
  if (started || failed) return;
  input += chunk;
  if (!input.includes("\n")) return;
  if (input !== "start\n") { failed = true; receipt.state = "invalid-start-handshake"; save(); process.exitCode = 127; process.stdin.destroy(); return; }
  try { process.kill(-process.pid, 0); }
  catch (error: unknown) { failed = true; receipt.state = "group-ownership-error"; receipt.error = error instanceof Error ? error.message : String(error); save(); process.exitCode = 127; process.stdin.destroy(); return; }
  started = true; receipt.state = "running"; process.stdin.destroy();
  const child = spawn(executable, argv.slice(1), { cwd: process.cwd(), env: process.env, stdio: ["ignore", "inherit", "inherit"], detached: false });
  receipt.childPid = child.pid ?? null; save();
  child.on("error", (error: Error) => { failed = true; receipt.state = "spawn-error"; receipt.error = error.message; save(); process.exitCode = 127; });
  child.on("close", (status: number | null, signal: NodeJS.Signals | null) => {
    if (failed) return;
    receipt.state = "completed"; receipt.childStatus = status; receipt.childSignal = signal; save();
    process.exitCode = status ?? (128 + (signal === null ? 0 : constants.signals[signal] ?? 0));
  });
});
process.stdin.on("end", () => {
  if (!started && !failed) { receipt.state = "owner-ended-before-start"; save(); process.exitCode = 127; }
});
