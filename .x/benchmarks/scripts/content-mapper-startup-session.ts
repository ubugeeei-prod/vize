import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

type Request = { id: number; [key: string]: unknown };
type Options = {
  workspace: string;
  output: string;
  requests: readonly Request[];
  timeoutMs?: number;
};

/** Own the timing wrapper and mapper as one bounded POSIX process group. */
export async function startupSession(
  executable: string,
  args: string[],
  name: string,
  options: Options,
) {
  assert.notEqual(process.platform, "win32", "the timing probe requires POSIX process groups");
  const packets: Record<string, unknown>[] = [],
    stdout: Buffer[] = [],
    stderr: Buffer[] = [];
  const state: {
    closed: boolean;
    failure?: Error;
    terminal?: { code: number | null; signal: NodeJS.Signals | null };
    groupError?: string;
  } = { closed: false };
  let pending = Buffer.alloc(0),
    wake: (() => void) | undefined;
  let rejectFailure: (reason: Error) => void = () => {};
  const failed = new Promise<never>((_, reject) => {
    rejectFailure = reject;
  });
  void failed.catch(() => {});
  const fail = (error: unknown) => {
    state.failure ??= error instanceof Error ? error : new Error(String(error));
    rejectFailure(state.failure);
    wake?.();
  };
  const started = performance.now();
  const child = spawn(
    "/usr/bin/time",
    [process.platform === "darwin" ? "-l" : "-v", executable, ...args],
    {
      cwd: options.workspace,
      detached: true,
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  const closed = new Promise<void>((resolve) => {
    child.once("error", fail);
    child.once("close", (code, signal) => {
      state.closed = true;
      state.terminal = { code, signal };
      resolve();
      wake?.();
    });
  });
  child.stdin.on("error", fail);
  const responseTimes: number[] = [];
  child.stdout.on("data", (chunk: Buffer) => {
    try {
      stdout.push(chunk);
      pending = Buffer.concat([pending, chunk]);
      for (;;) {
        const end = pending.indexOf("\r\n\r\n");
        if (end < 0) return;
        const match = /^Content-Length: (\d+)$/im.exec(pending.subarray(0, end).toString());
        assert.ok(match);
        const length = Number(match[1]);
        if (pending.length < end + 4 + length) return;
        packets.push(JSON.parse(pending.subarray(end + 4, end + 4 + length).toString()));
        responseTimes.push(performance.now() - started);
        pending = pending.subarray(end + 4 + length);
        wake?.();
      }
    } catch (error) {
      fail(error);
    }
  });
  child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
  let cleanupAttempted = false;
  const killGroup = () => {
    if (cleanupAttempted) return;
    cleanupAttempted = true;
    if (child.pid === undefined || child.pid <= 1) return;
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") state.groupError = String(error);
    }
  };
  const timeoutMs = options.timeoutMs ?? 30_000;
  const deadline = setTimeout(() => {
    fail(new Error(`mapper session deadline expired after ${timeoutMs} ms`));
    killGroup();
  }, timeoutMs);
  async function exchange() {
    for (const request of options.requests) {
      const body = Buffer.from(JSON.stringify(request));
      child.stdin.write(
        Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]),
      );
      while (packets.length < request.id) {
        if (state.failure) throw state.failure;
        assert.equal(state.closed, false, "mapper exited before its complete reply");
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
        wake = undefined;
      }
      assert.equal(packets[request.id - 1]?.id, request.id);
    }
    child.stdin.end();
    await closed;
    if (state.failure) throw state.failure;
    assert.deepEqual(state.terminal, { code: 0, signal: null });
    assert.equal(pending.length, 0);
    assert.equal(packets.length, options.requests.length);
    const timing = Buffer.concat(stderr).toString();
    const rss =
      process.platform === "darwin"
        ? /^\s*(\d+)\s+maximum resident set size$/m.exec(timing)
        : /Maximum resident set size \(kbytes\): (\d+)/.exec(timing);
    assert.ok(rss, "time must report peak RSS");
    const cpu =
      process.platform === "darwin"
        ? /([\d.]+) real\s+([\d.]+) user\s+([\d.]+) sys/.exec(timing)
        : undefined;
    if (process.platform === "darwin") assert.ok(cpu);
    const userSeconds = cpu
      ? Number(cpu[2])
      : Number(/User time \(seconds\): ([\d.]+)/.exec(timing)?.[1]);
    const systemSeconds = cpu
      ? Number(cpu[3])
      : Number(/System time \(seconds\): ([\d.]+)/.exec(timing)?.[1]);
    assert.ok(Number.isFinite(userSeconds) && Number.isFinite(systemSeconds));
    return {
      packets,
      initializeMs: responseTimes[0],
      completeMs: performance.now() - started,
      peakRssBytes: Number(rss[1]) * (process.platform === "darwin" ? 1 : 1024),
      userSeconds,
      systemSeconds,
    };
  }
  let cleanupTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([exchange(), failed]);
  } finally {
    clearTimeout(deadline);
    if (!state.closed) {
      killGroup();
      await Promise.race([
        closed,
        new Promise<void>((resolve) => {
          cleanupTimer = setTimeout(resolve, 1000);
        }),
      ]);
      clearTimeout(cleanupTimer);
      if (!state.closed) {
        child.stdin.destroy();
        child.stdout.destroy();
        child.stderr.destroy();
      }
    }
    fs.writeFileSync(path.join(options.output, `${name}.stdout`), Buffer.concat(stdout));
    fs.writeFileSync(path.join(options.output, `${name}.stderr`), Buffer.concat(stderr));
    fs.writeFileSync(
      path.join(options.output, `${name}.packets.json`),
      JSON.stringify(packets, null, 2) + "\n",
    );
    fs.writeFileSync(
      path.join(options.output, `${name}.status.json`),
      JSON.stringify(
        { ...state, failure: state.failure?.message ?? null, processGroup: child.pid ?? null },
        null,
        2,
      ) + "\n",
    );
  }
}
