import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { lifetime, type Lifetime } from "./deadline.ts";

export const BASE = "96a067b03dae28c6ffdd7aec7d90b604a9a16219";
export const HEAD = "4d0477d96d4f9c60b5da05b9208220e9f49fe2f0";
export const RECIPE = "cargo build --profile ci -p vize";
export const ROOT = process.cwd();
export const EVIDENCE = path.join(ROOT, "root-evidence");
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export function record(value: unknown, label = "object"): asserts value is Record<string, unknown> {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value), label);
}
export function json(value: unknown): asserts value is Json {
  if (value === null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number") {
    assert.ok(Number.isFinite(value));
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) json(entry);
    return;
  }
  record(value, "JSON value");
  for (const entry of Object.values(value)) json(entry);
}
export function readJson(file: string): unknown {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
export function sha(bytes: string | Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}
export function save(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}
let gitCall = 0;
export function git(source: string, ...args: string[]): string {
  const owner = lifetime();
  owner.assertOpen();
  const capMs = owner.budget.childMs(30_000);
  const directory = path.join(EVIDENCE, "git-reads", String(++gitCall));
  save(path.join(directory, "started.json"), {
    command: "git",
    args,
    cwd: source,
    capMs,
    workDeadlineMs: owner.budget.workDeadlineMs,
    controllerPid: process.pid,
  });
  const result = spawnSync("git", args, { cwd: source, timeout: capMs, killSignal: "SIGKILL" });
  fs.writeFileSync(path.join(directory, "stdout.bin"), result.stdout ?? "");
  fs.writeFileSync(path.join(directory, "stderr.bin"), result.stderr ?? "");
  save(path.join(directory, "outcome.json"), {
    pid: result.pid,
    status: result.status,
    signal: result.signal,
    error: result.error?.message ?? null,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr?.toString("utf8"));
  assert.equal(result.signal, null);
  return new TextDecoder("utf-8", { fatal: true }).decode(result.stdout).trim();
}
export async function captured(
  command: string,
  args: string[],
  cwd: string,
  label: string,
  env = process.env,
  options: { owner?: Lifetime; graceMs?: number; capMs?: number } = {},
): Promise<void> {
  const directory = path.join(EVIDENCE, "commands", label);
  fs.mkdirSync(directory, { recursive: true });
  const stdout = fs.openSync(path.join(directory, "stdout.bin"), "w");
  const stderr = fs.openSync(path.join(directory, "stderr.bin"), "w");
  const started = { command, args, cwd, controllerPid: process.pid, startedAt: Date.now() };
  save(path.join(directory, "started.json"), { ...started, phase: "configuring", pid: null });
  let owner: Lifetime | undefined;
  let status: number | null = null;
  let signal: NodeJS.Signals | null = null;
  let error: string | null = null;
  let pid: number | undefined;
  let capMs: number | undefined;
  let residualGroupAfterClose = false;
  let groupQuiescent = false;
  let timer: NodeJS.Timeout | undefined;
  let unregister: (() => void) | undefined;
  const cleanupErrors: string[] = [];
  try {
    owner = options.owner ?? lifetime();
    owner.assertOpen();
    capMs = owner.budget.childMs(options.capMs ?? 90 * 60_000);
    save(path.join(directory, "started.json"), {
      ...started,
      phase: "launching",
      pid: null,
      capMs,
      anchor: owner.budget.anchor,
    });
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: ["ignore", stdout, stderr],
      detached: process.platform !== "win32",
    });
    pid = child.pid;
    let closed = false;
    const close = new Promise<void>((resolve) => {
      child.once("close", (code, receivedSignal) => {
        status = code;
        signal = receivedSignal;
        closed = true;
        resolve();
      });
    });
    child.once("error", (failure) => {
      error = failure.message;
    });
    const groupExists = (): boolean => {
      if (!pid) return false;
      if (process.platform === "win32") return !closed;
      try {
        process.kill(-pid, 0);
        return true;
      } catch (failure) {
        if (failure instanceof Error && "code" in failure && failure.code === "ESRCH") return false;
        throw failure;
      }
    };
    const quiescent = async (ms: number): Promise<boolean> => {
      const until = Date.now() + ms;
      do {
        if (closed && !groupExists()) return true;
        await new Promise<void>((resolve) => setTimeout(resolve, 10));
      } while (Date.now() < until);
      return closed && !groupExists();
    };
    const kill = (sentSignal: NodeJS.Signals) => {
      if (!pid) return;
      try {
        if (process.platform === "win32") {
          if (!closed) child.kill(sentSignal);
        } else process.kill(-pid, sentSignal);
      } catch (failure) {
        if (!(failure instanceof Error && "code" in failure && failure.code === "ESRCH"))
          cleanupErrors.push(String(failure));
      }
    };
    unregister = owner.register(
      label,
      { pid: pid ?? null, command, args, cwd, directory },
      async (reason) => {
        try {
          save(path.join(directory, "termination.json"), {
            reason,
            pid: pid ?? null,
            at: Date.now(),
            forcedCleanup: true,
          });
        } catch (failure) {
          cleanupErrors.push(String(failure));
        }
        kill("SIGTERM");
        if (!(await quiescent(options.graceMs ?? 5000))) kill("SIGKILL");
        if (!(await quiescent(5000)))
          throw new Error(`${label}: process group did not become quiescent with actual stdio EOF`);
      },
    );
    save(path.join(directory, "started.json"), {
      ...started,
      phase: "spawned",
      pid: pid ?? null,
      capMs,
      anchor: owner.budget.anchor,
    });
    timer = setTimeout(() => {
      void owner?.terminate(`${label}: bounded child deadline`);
    }, capMs);
    await close;
    residualGroupAfterClose = groupExists();
    if (residualGroupAfterClose && !(await quiescent(250)))
      await owner.terminate(`${label}: residual process group after launcher close`);
    await owner.settled();
    groupQuiescent = !groupExists();
  } catch (failure) {
    error = failure instanceof Error ? failure.message : String(failure);
    if (pid && owner) await owner.terminate(`${label}: capture controller failure`);
  } finally {
    clearTimeout(timer);
    await owner?.settled();
    unregister?.();
    fs.closeSync(stdout);
    fs.closeSync(stderr);
  }
  // Durable raw streams and the original outcome always precede assertions.
  save(path.join(directory, "outcome.json"), {
    command,
    args,
    cwd,
    pid: pid ?? null,
    capMs: capMs ?? null,
    status,
    signal,
    error,
    termination: owner?.reason ?? null,
    cleanupErrors,
    residualGroupAfterClose,
    groupQuiescent,
  });
  assert.equal(error, null, `${label}: ${error}`);
  assert.equal(owner?.reason, null, label);
  assert.deepEqual(cleanupErrors, []);
  assert.equal(
    groupQuiescent,
    true,
    "no descendant may mutate retained evidence after launcher close",
  );
  assert.equal(signal, null, label);
  assert.equal(status, 0, label);
}
export function sourceRoot(role: "base" | "head"): string {
  return path.join(ROOT, role);
}
export function clean(source: string, revision: string): void {
  assert.equal(git(source, "rev-parse", "HEAD"), revision);
  assert.equal(git(source, "status", "--porcelain", "--untracked-files=no"), "");
}
