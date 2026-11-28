import assert from "node:assert/strict";
import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { performance } from "node:perf_hooks";
import { write, type Row } from "./vite-source-pair-data.ts";

export function parseUsage(text: string): { cpuSeconds: number; rssBytes: number } {
  const field = (label: string): number => {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = new RegExp("^\\s*" + escaped + ":\\s*(\\d+(?:\\.\\d+)?)\\s*$", "m").exec(text);
    assert.ok(match, "Missing GNU time field: " + label);
    return Number(match[1]);
  };
  return {
    cpuSeconds: field("User time (seconds)") + field("System time (seconds)"),
    rssBytes: field("Maximum resident set size (kbytes)") * 1024,
  };
}
export function liveGroup(group: number): boolean {
  return execFileSync("ps", ["-axo", "pid=,pgid=,stat="], { encoding: "utf8" })
    .split("\n")
    .some((line) => {
      const fields = line.trim().split(/\s+/);
      return fields.length === 3 && Number(fields[1]) === group && !fields[2].startsWith("Z");
    });
}
async function stop(child: ChildProcess): Promise<void> {
  const group = child.pid;
  if (group === undefined) return;
  for (const [signal, budget] of [
    ["SIGTERM", 3000],
    ["SIGKILL", 1000],
  ] as const) {
    try {
      process.kill(-group, signal);
    } catch (error: unknown) {
      if (liveGroup(group)) throw error;
    }
    const until = performance.now() + budget;
    do {
      if (!liveGroup(group)) return;
      await delay(25);
    } while (performance.now() < until);
  }
  throw new Error("Own child group still has live members after cleanup: " + group);
}
export class Interrupted extends Error {
  readonly exitCode: number;
  constructor(signal: NodeJS.Signals) {
    super("Interrupted by " + signal);
    this.exitCode = 128 + (signal === "SIGTERM" ? 15 : signal === "SIGINT" ? 2 : 1);
  }
}
export class Runtime {
  readonly output: string;
  readonly rows: Row[] = [];
  private readonly deadline: number;
  private readonly perChildMs: number;
  private readonly controller = new AbortController();
  private child: ChildProcess | undefined;
  private readonly handlers: Map<NodeJS.Signals, () => void>;
  constructor(output: string, minutes = 25, perChildMs = 120_000) {
    this.output = output;
    fs.mkdirSync(output, { recursive: true });
    this.deadline = performance.now() + minutes * 60_000;
    this.perChildMs = perChildMs;
    this.handlers = new Map(
      ["SIGTERM", "SIGHUP", "SIGINT"].map((name) => {
        const signal: NodeJS.Signals =
          name === "SIGTERM" ? "SIGTERM" : name === "SIGHUP" ? "SIGHUP" : "SIGINT";
        const handler = (): void => {
          if (!this.controller.signal.aborted) this.controller.abort(new Interrupted(signal));
        };
        process.on(signal, handler);
        return [signal, handler];
      }),
    );
  }
  async close(): Promise<void> {
    try {
      if (this.child) await stop(this.child);
    } finally {
      for (const [signal, handler] of this.handlers) process.off(signal, handler);
    }
  }
  async run(
    command: string[],
    cwd: string,
    tag: string,
    extra: NodeJS.ProcessEnv = {},
    measured = true,
    observed = false,
  ): Promise<{ metrics: Row; stdout: string }> {
    assert.ok(!this.controller.signal.aborted, "runtime already interrupted");
    assert.ok(
      !fs.existsSync(path.join(this.output, tag + ".process.json")),
      "never overwrite a sample",
    );
    const env = { ...process.env };
    for (const name of [
      "NODE_OPTIONS",
      "TIMINGS_FILE",
      "BATCH",
      "DEDUPE_WATCH",
      "P1_REQUEST_RECEIPT",
      "P1_OBSERVE_DEV",
      "P1_DEV_VECTORS",
      "DUMP",
      "NAPI_RS_NATIVE_LIBRARY_PATH",
      "NAPI_RS_FORCE_WASI",
    ])
      delete env[name];
    Object.assign(env, { COMPILER: "vize", RAYON_NUM_THREADS: "16", LC_ALL: "C" }, extra);
    const stdout = path.join(this.output, tag + ".stdout.log"),
      stderr = path.join(this.output, tag + ".stderr.log");
    const usage = path.join(this.output, tag + ".usage.txt");
    const argv = measured ? ["/usr/bin/time", "-v", "-o", usage, ...command] : command;
    const row: Row = {
      tag,
      command,
      observed,
      startedUTC: new Date().toISOString(),
      batchEnvironment: null,
      effectivePrecompileBatchSize: 128,
      nativeEnvironment: { NAPI_RS_NATIVE_LIBRARY_PATH: null, NAPI_RS_FORCE_WASI: null },
    };
    const then = performance.now();
    assert.ok(then < this.deadline, "benchmark budget exhausted");
    const out = fs.openSync(stdout, "wx"),
      err = fs.openSync(stderr, "wx");
    let timer: ReturnType<typeof setTimeout> | undefined;
    let interrupt: (() => void) | undefined;
    let closeCompletion: Promise<void> | undefined;
    try {
      // Signal callbacks run only after this synchronous spawn+ownership publication.
      const child = spawn(argv[0], argv.slice(1), {
        cwd,
        env,
        detached: true,
        stdio: ["ignore", out, err],
      });
      this.child = child;
      row.ownedGroup = child.pid ?? null;
      closeCompletion = new Promise<void>((resolve) =>
        child.once("close", (code, signal) => {
          row.commandExitCode = code;
          row.exitSignal = signal;
          resolve();
        }),
      );
      row.exitCode = await new Promise<number | null>((resolve, reject) => {
        child.once("error", reject);
        child.once("close", (code) => resolve(code));
        interrupt = () => reject(this.controller.signal.reason);
        this.controller.signal.addEventListener("abort", interrupt, { once: true });
        timer = setTimeout(
          () => reject(new Error("Own child timeout: " + tag)),
          Math.min(this.perChildMs, Math.max(100, this.deadline - performance.now())),
        );
      });
      row.wallMs = performance.now() - then;
    } catch (error: unknown) {
      row.error = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
      if (interrupt) this.controller.signal.removeEventListener("abort", interrupt);
      row.finishedUTC = new Date().toISOString();
      row.allOwnChildrenExited = false;
      fs.closeSync(out);
      fs.closeSync(err);
      try {
        if (this.child) await stop(this.child);
        if (closeCompletion) await closeCompletion;
        this.child = undefined;
        row.allOwnChildrenExited = true;
      } finally {
        this.rows.push(row);
        write(path.join(this.output, tag + ".process.json"), row);
      }
    }
    assert.equal(row.exitCode, 0, tag + ": " + fs.readFileSync(stderr, "utf8").slice(-2000));
    if (measured) Object.assign(row, parseUsage(fs.readFileSync(usage, "utf8")));
    // Persist resources too, after parsing exact GNU time units.
    write(path.join(this.output, tag + ".process.json"), row);
    return { metrics: row, stdout: fs.readFileSync(stdout, "utf8") };
  }
}
