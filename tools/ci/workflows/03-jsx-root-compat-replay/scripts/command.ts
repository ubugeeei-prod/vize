/** Synchronous children use the default inherited process group, under one outer guardian. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileHash, utf8 } from "./admission.ts";

export function save(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  const fd = openSync(file, "wx", 0o600);
  try {
    writeFileSync(fd, JSON.stringify(value, null, 2) + "\n");
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
export function command(options: {
  argv: string[];
  cwd: string;
  raw: string;
  timeoutMs: number;
  deadlineMs: number;
  env: NodeJS.ProcessEnv;
}) {
  assert(options.argv.length > 0);
  assert(
    options.deadlineMs - Date.now() >= options.timeoutMs + 10_000,
    "late child launch refused; preserve archive reserve",
  );
  mkdirSync(options.raw, { recursive: true });
  const out = join(options.raw, "stdout.bin"),
    err = join(options.raw, "stderr.bin");
  const stdout = openSync(out, "wx", 0o600),
    stderr = openSync(err, "wx", 0o600);
  let outcome: { status: number | null; signal: NodeJS.Signals | null; error: string | null };
  try {
    const child = spawnSync(options.argv[0]!, options.argv.slice(1), {
      cwd: options.cwd,
      env: options.env,
      stdio: ["ignore", stdout, stderr],
      timeout: options.timeoutMs,
      killSignal: "SIGKILL",
    });
    outcome = { status: child.status, signal: child.signal, error: child.error?.message ?? null };
    save(join(options.raw, "outcome.json"), {
      argv: options.argv,
      cwd: options.cwd,
      environment: options.env,
      timeoutMs: options.timeoutMs,
      deadlineMs: options.deadlineMs,
      detached: false,
      ownership: "same single outer guardian process group",
      ...outcome,
    });
    fsyncSync(stdout);
    fsyncSync(stderr);
  } finally {
    closeSync(stdout);
    closeSync(stderr);
  }
  const streams = {
    stdout: { file: out, ...fileHash(out) },
    stderr: { file: err, ...fileHash(err) },
  };
  save(join(options.raw, "streams.json"), streams);
  return { ...outcome, streams };
}
export function successful(result: ReturnType<typeof command>): void {
  assert.equal(result.status, 0);
  assert.equal(result.signal, null);
  assert.equal(result.error, null);
}
export function stdoutText(result: ReturnType<typeof command>): string {
  assert(result.streams.stdout.bytes <= 32 * 1024 * 1024);
  return utf8(readFileSync(result.streams.stdout.file));
}
