import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const alive = (pid: number) => {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ESRCH")
      return false;
    throw error;
  }
};
const kill = (pid: number, signal: NodeJS.Signals) => {
  try {
    process.kill(-pid, signal);
  } catch (error) {
    if (!(error && typeof error === "object" && "code" in error && error.code === "ESRCH"))
      throw error;
  }
};
async function drain(pid: number, ms: number) {
  const end = Date.now() + ms;
  while (alive(pid) && Date.now() < end) await sleep(25);
  return !alive(pid);
}
export async function capture(options: {
  evidence: string;
  label: string;
  argv: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  deadline: number;
  signal?: AbortSignal;
}) {
  const { evidence, label, argv, cwd, env, deadline, signal } = options;
  assert.match(label, /^[a-z0-9-]+$/);
  assert(argv.length > 0 && argv.every((arg) => !arg.includes("\0")));
  assert(Number.isSafeInteger(deadline));
  fs.mkdirSync(evidence, { recursive: true });
  const file = (suffix: string) => path.join(evidence, `${label}.${suffix}`);
  const save = (suffix: string, value: unknown) =>
    fs.writeFileSync(file(suffix), JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
  fs.writeFileSync(file("argv0"), argv.join("\0") + "\0", { flag: "wx" });
  const stdout = fs.openSync(file("stdout"), "wx"),
    stderr = fs.openSync(file("stderr"), "wx");
  let pid: number | undefined,
    code: number | null = null,
    exitSignal: NodeJS.Signals | null = null;
  let spawnError: string | null = null,
    neededCleanup = false,
    drained = false,
    deadlineFired = false;
  let deadlineTimer: ReturnType<typeof setTimeout> | undefined,
    killTimer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    if (!pid) return;
    kill(pid, "SIGTERM");
    killTimer ??= setTimeout(() => {
      if (pid) kill(pid, "SIGKILL");
    }, 5_000);
  };
  try {
    if (signal?.aborted || Date.now() >= deadline) {
      fs.writeFileSync(file("status"), "NOT_STARTED\n", { flag: "wx" });
      save("exit.json", { state: "not-started", deadline, aborted: signal?.aborted ?? false });
      return { passed: false, code, exitSignal, drained: true };
    }
    const seconds = Math.max(1, Math.floor((deadline - Date.now()) / 1000));
    const child = spawn("timeout", ["--signal=TERM", "--kill-after=5s", `${seconds}s`, ...argv], {
      cwd,
      env,
      detached: true,
      stdio: ["ignore", stdout, stderr],
    });
    pid = child.pid;
    signal?.addEventListener("abort", stop, { once: true });
    deadlineTimer = setTimeout(
      () => {
        deadlineFired = true;
        stop();
      },
      Math.max(0, deadline - Date.now()),
    );
    await new Promise<void>((resolve) => {
      child.once("error", (error) => {
        spawnError = String(error);
      });
      child.once("close", (status, childSignal) => {
        code = status;
        exitSignal = childSignal;
        resolve();
      });
    });
    // The original close status is saved before group cleanup, hashing or decoding.
    fs.writeFileSync(file("status"), `${code ?? `SIGNAL:${exitSignal ?? "SPAWN"}`}\n`, {
      flag: "wx",
    });
    save("exit.json", { code, signal: exitSignal, spawnError, pid, deadline, deadlineFired });
    if (pid) {
      drained = await drain(pid, 2_000);
      if (!drained) {
        neededCleanup = true;
        kill(pid, "SIGTERM");
        if (!(await drain(pid, 500))) kill(pid, "SIGKILL");
        drained = await drain(pid, 2_000);
      }
    } else drained = true;
    save("group.json", { pid, drained, neededCleanup });
    const bounded = ["stdout", "stderr"].every(
      (suffix) => fs.statSync(file(suffix)).size <= 64 * 1024 * 1024,
    );
    return {
      passed:
        code === 0 &&
        exitSignal === null &&
        spawnError === null &&
        drained &&
        !neededCleanup &&
        !deadlineFired &&
        bounded,
      code,
      exitSignal,
      drained,
    };
  } finally {
    signal?.removeEventListener("abort", stop);
    clearTimeout(deadlineTimer);
    clearTimeout(killTimer);
    if (pid && alive(pid)) kill(pid, "SIGKILL");
    fs.closeSync(stdout);
    fs.closeSync(stderr);
  }
}
