import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { closeSync, fsyncSync, openSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { sha as hash } from "./contract.mjs";

function append(directory, record) {
  const journal = openSync(path.join(directory, "commands.jsonl"), "a", 0o600);
  try {
    writeFileSync(journal, JSON.stringify(record) + "\n");
    fsyncSync(journal);
  } finally {
    closeSync(journal);
  }
}

// A durable start receipt precedes spawn. A hard kill leaves an unfinished
// start, never an invented exit or completed-call receipt. No retry occurs here.
export function recordedCommand(directory, label, executable, args, { cwd, env, timeout }) {
  assert.match(label, /^[a-z0-9-]+$/u);
  const stdout = path.join(directory, `${label}.stdout`),
    stderr = path.join(directory, `${label}.stderr`),
    out = openSync(stdout, "wx"),
    err = openSync(stderr, "wx");
  const start = {
    label,
    executable,
    args,
    cwd,
    started_at: new Date().toISOString(),
    stdout: path.relative(directory, stdout),
    stderr: path.relative(directory, stderr),
  };
  let result;
  try {
    append(directory, { event: "start", ...start, timeout_ms: timeout, kill_signal: "SIGTERM" });
    result = spawnSync(executable, args, {
      cwd,
      env,
      stdio: ["ignore", out, err],
      timeout,
      killSignal: "SIGTERM",
    });
  } catch (error) {
    result = { status: null, signal: null, error };
  } finally {
    closeSync(out);
    closeSync(err);
  }
  const row = {
    ...start,
    ended_at: new Date().toISOString(),
    status: result.status,
    signal: result.signal,
    error: result.error?.message ?? null,
    stdout_bytes: readFileSync(stdout).length,
    stdout_sha256: hash(readFileSync(stdout)),
    stderr_bytes: readFileSync(stderr).length,
    stderr_sha256: hash(readFileSync(stderr)),
  };
  append(directory, { event: "end", ...row });
  return { row, stdout: readFileSync(stdout, "utf8"), stderr: readFileSync(stderr, "utf8") };
}
