import fs from "node:fs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";

export async function observe(binary: string, config: string, directory: string) {
  const stdoutPath = `${directory}-observer-stdout.txt`;
  const stderrPath = `${directory}-observer-stderr.txt`;
  const stdout = fs.openSync(stdoutPath, "wx");
  const stderr = fs.openSync(stderrPath, "wx");
  try {
    return await new Promise<{
      stdout: string;
      stderr: string;
      status: number | null;
      signal: NodeJS.Signals | null;
      error: string | null;
      outer_cancelled: boolean;
      containment_kill: boolean;
    }>((resolve) => {
      const child = spawn(binary, [config, directory], {
        detached: true,
        stdio: ["pipe", stdout, stderr],
      });
      const input = child.stdin;
      assert.ok(input);
      let exited = false;
      let error: string | null = null;
      let cancelled = false;
      let containment = false;
      // Pipe cancellation is handled by the live observer alongside its owned
      // pidfd, allowing its normal kill/wait/termios/drain finalization.
      const cancel = () => {
        cancelled = true;
        input.end("cancel\n");
      };
      input.on("error", (value: Error) => {
        error ??= value.message;
      });
      const cancelTimer = setTimeout(cancel, 130_000);
      const killTimer = setTimeout(() => {
        if (exited || child.pid === undefined) return;
        containment = true;
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch (value) {
          error ??= value instanceof Error ? value.message : String(value);
        }
      }, 150_000);
      // This numeric process-group fallback is failed-run containment, not a
      // race-free identity claim. Never schedule it after completed child exit.
      const clear = () => {
        exited = true;
        clearTimeout(cancelTimer);
        clearTimeout(killTimer);
      };
      child.once("error", (value: Error) => {
        error ??= value.message;
        clear();
      });
      child.once("exit", clear);
      child.once("close", (status, signal) => {
        clear();
        resolve({
          stdout: fs.readFileSync(stdoutPath, "utf8"),
          stderr: fs.readFileSync(stderrPath, "utf8"),
          status,
          signal,
          error,
          outer_cancelled: cancelled,
          containment_kill: containment,
        });
      });
    });
  } finally {
    fs.closeSync(stdout);
    fs.closeSync(stderr);
  }
}
