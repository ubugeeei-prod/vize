import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { closeSync, fsyncSync, openSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { sha } from "./common.mjs";

export function durable(directory, row) {
  const fd = openSync(path.join(directory, "commands.jsonl"), "a", 0o600);
  try { writeFileSync(fd, JSON.stringify(row) + "\n"); fsyncSync(fd); }
  finally { closeSync(fd); }
}
export function begin(directory, label, executable, args, options) {
  assert.match(label, /^[a-z0-9-]+$/u);
  const row = {
    label, executable, args, cwd: options.cwd, environment: options.env,
    timeout_ms: options.timeout, started_at: new Date().toISOString(),
    stdout: label + ".stdout", stderr: label + ".stderr",
  };
  const stdout = openSync(path.join(directory, row.stdout), "wx");
  const stderr = openSync(path.join(directory, row.stderr), "wx");
  durable(directory, { event: "start", ...row });
  return { row, stdout, stderr };
}
export function finish(directory, begun, result) {
  closeSync(begun.stdout); closeSync(begun.stderr);
  const bytes = (name) => readFileSync(path.join(directory, name));
  const row = {
    ...begun.row, ended_at: new Date().toISOString(),
    status: result.status ?? null, signal: result.signal ?? null,
    error: result.error?.message ?? result.error ?? null,
    stdout_bytes: bytes(begun.row.stdout).length, stdout_sha256: sha(bytes(begun.row.stdout)),
    stderr_bytes: bytes(begun.row.stderr).length, stderr_sha256: sha(bytes(begun.row.stderr)),
  };
  durable(directory, { event: "end", ...row });
  return row;
}
export function recorded(directory, label, executable, args, options) {
  const begun = begin(directory, label, executable, args, options);
  let result;
  try {
    result = spawnSync(executable, args, {
      cwd: options.cwd, env: options.env, timeout: options.timeout,
      killSignal: "SIGKILL", stdio: ["ignore", begun.stdout, begun.stderr],
    });
  } catch (error) { result = { error }; }
  const row = finish(directory, begun, result);
  assert.equal(row.status, 0, label + " failed; partial raw evidence retained");
  assert.equal(row.signal, null);
  assert.equal(row.error, null);
  return { row, stdout: readFileSync(path.join(directory, row.stdout), "utf8") };
}
