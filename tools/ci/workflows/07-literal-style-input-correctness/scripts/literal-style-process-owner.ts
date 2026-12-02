import { spawn } from "node:child_process";
import { array, integer, keys, readJson, string, writeJson } from "./literal-style-io.ts";

const requestPath = process.argv[2];
if (requestPath === undefined || process.platform === "win32")
  throw new Error("POSIX process-owner request required");
const request = keys(
  readJson(requestPath),
  ["command", "args", "cwd", "deadline", "childStatusPath", "childStartedPath"],
  "process owner request",
);
const command = string(request.command, "command");
const args = array(request.args, "arguments").map((value) => string(value, "argument"));
const cwd = string(request.cwd, "working directory");
const deadline = integer(request.deadline, "absolute child deadline");
const statusPath = string(request.childStatusPath, "terminal status path");
const startedPath = string(request.childStartedPath, "started path");
if (Date.now() >= deadline) {
  writeJson(statusPath, { status: null, signal: null, spawnError: null, timedOut: true });
  process.exitCode = 124;
} else {
  const child = spawn(command, args, { cwd, detached: true, stdio: ["ignore", 1, 2] });
  let timedOut = false;
  let spawnError: string | null = null;
  const timer = setTimeout(
    () => {
      timedOut = true;
      if (child.pid !== undefined) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch (error: unknown) {
          if (!(error instanceof Error) || !("code" in error) || error.code !== "ESRCH")
            throw error;
        }
      }
    },
    Math.max(1, deadline - Date.now()),
  );
  child.once("spawn", () => {
    const pid = child.pid;
    if (pid === undefined || pid <= 1) throw new Error("Invalid detached child group");
    writeJson(startedPath, { pid });
  });
  child.once("error", (error) => {
    spawnError = error.message;
  });
  child.once("close", (status, signal) => {
    clearTimeout(timer);
    writeJson(statusPath, { status, signal, spawnError, timedOut });
    process.exitCode = timedOut ? 124 : (status ?? 1);
  });
}
