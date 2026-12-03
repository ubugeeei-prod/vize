/** Kernel file descriptors preserve bytes even if the observer is interrupted. */
import { spawn } from "node:child_process";
import { closeSync, openSync } from "node:fs";
export async function captureProcess(
  executable: string,
  args: string[],
  options: {
    cwd: string;
    env: NodeJS.ProcessEnv;
    timeout: number;
    stdout: string;
    stderr: string;
  },
) {
  const stdout = openSync(options.stdout, "wx");
  let stderr: number | undefined;
  try {
    stderr = openSync(options.stderr, "wx");
    const child = spawn(executable, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ["ignore", stdout, stderr],
      detached: true,
    });
    return await new Promise<{
      status: number | null;
      signal: NodeJS.Signals | null;
      error: string | null;
    }>((complete) => {
      let error: string | null = null;
      function killGroup(): void {
        if (!child.pid) return;
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch (caught: unknown) {
          if (!(caught instanceof Error && "code" in caught && caught.code === "ESRCH"))
            error = caught instanceof Error ? caught.message : String(caught);
        }
      }
      const timer = setTimeout(() => {
        error = "process exceeded its bounded work deadline";
        killGroup();
      }, options.timeout);
      child.once("error", (caught) => {
        error = caught.message;
      });
      child.once("close", (status, signal) => {
        clearTimeout(timer);
        if (status !== 0 || error) killGroup();
        complete({ status, signal, error });
      });
    });
  } finally {
    closeSync(stdout);
    if (stderr !== undefined) closeSync(stderr);
  }
}
