import { spawn } from "node:child_process";
import { array, integer, keys, readJson, string, writeJson } from "./literal-style-io.ts";

async function drainGroup(
  pid: number | undefined,
  deadline: number,
): Promise<{
  groupDrained: boolean;
  forcedCleanup: boolean;
  groupError: string | null;
}> {
  if (pid === undefined) return { groupDrained: true, forcedCleanup: false, groupError: null };
  const until = Math.min(deadline, Date.now() + 1000);
  while (true) {
    try {
      process.kill(-pid, 0);
    } catch (error: unknown) {
      if (error instanceof Error && "code" in error && error.code === "ESRCH")
        return { groupDrained: true, forcedCleanup: false, groupError: null };
      return {
        groupDrained: false,
        forcedCleanup: false,
        groupError: error instanceof Error ? error.message : String(error),
      };
    }
    if (Date.now() >= until) {
      let groupError: string | null = null;
      try {
        process.kill(-pid, "SIGKILL");
      } catch (error: unknown) {
        if (!(error instanceof Error) || !("code" in error) || error.code !== "ESRCH")
          groupError = error instanceof Error ? error.message : String(error);
      }
      // A forced cleanup is refusal even if its direct parent had exit zero.
      // No claim that every descendant was observed terminating follows.
      return { groupDrained: false, forcedCleanup: true, groupError };
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
  }
}

export async function observeGroupDrain(
  pid: number | undefined,
  deadline: number,
): Promise<{
  groupDrained: boolean;
  forcedCleanup: boolean;
  groupError: string | null;
  timedOut: boolean;
}> {
  const group = await drainGroup(pid, deadline);
  return { ...group, timedOut: Date.now() >= deadline };
}

async function main(): Promise<void> {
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
    writeJson(statusPath, {
      status: null,
      signal: null,
      spawnError: null,
      timedOut: true,
      groupDrained: true,
      forcedCleanup: false,
      groupError: null,
      directStatusError: null,
    });
    process.exitCode = 124;
  } else {
    const child = spawn(command, args, {
      cwd,
      detached: true,
      stdio: ["ignore", 1, 2],
      env: { ...process.env, VIZE_LITERAL_EXPECTED_OWNER_PID: String(process.pid) },
    });
    let timedOut = false;
    let spawnError: string | null = null;
    let startupCleanup = false;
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
      try {
        if (pid === undefined || pid <= 1) throw new Error("Invalid detached child group");
        writeJson(startedPath, { pid });
      } catch (error: unknown) {
        spawnError = error instanceof Error ? error.message : String(error);
        startupCleanup = true;
        if (pid !== undefined && pid > 1) {
          try {
            process.kill(-pid, "SIGKILL");
          } catch (cleanup: unknown) {
            if (!(cleanup instanceof Error) || !("code" in cleanup) || cleanup.code !== "ESRCH")
              spawnError += "; cleanup: " + String(cleanup);
          }
        }
      }
    });
    child.once("error", (error) => {
      spawnError = error.message;
    });
    child.once("close", async (status, signal) => {
      clearTimeout(timer);
      let directStatusError: string | null = null;
      try {
        // Actual close values must survive an owner failure during later drain.
        writeJson(statusPath + ".direct.json", {
          pid: child.pid ?? null,
          status,
          signal,
          spawnError,
          timedOut,
        });
      } catch (error: unknown) {
        directStatusError =
          error instanceof Error ? error.message : "Direct status retention failed";
      }
      const { timedOut: lateDrain, ...group } = await observeGroupDrain(child.pid, deadline);
      timedOut ||= lateDrain;
      writeJson(statusPath, {
        status,
        signal,
        spawnError,
        timedOut,
        ...group,
        forcedCleanup: group.forcedCleanup || startupCleanup,
        directStatusError,
      });
      process.exitCode = timedOut
        ? 124
        : directStatusError !== null ||
            spawnError !== null ||
            startupCleanup ||
            !group.groupDrained ||
            group.forcedCleanup ||
            group.groupError !== null
          ? 1
          : (status ?? 1);
    });
  }
}
if (import.meta.main) await main();
