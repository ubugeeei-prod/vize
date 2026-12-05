import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, fsyncSync, openSync, readFileSync, readSync, writeFileSync } from "node:fs";
import path from "node:path";

function fileReceipt(file) {
  const descriptor = openSync(file, "r"),
    buffer = Buffer.alloc(1024 * 1024),
    digest = createHash("sha256");
  let bytes = 0;
  try {
    for (;;) {
      const count = readSync(descriptor, buffer, 0, buffer.length, null);
      if (count === 0) break;
      digest.update(buffer.subarray(0, count));
      bytes += count;
    }
  } finally {
    closeSync(descriptor);
  }
  return { bytes, sha256: digest.digest("hex") };
}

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
export function recordedCommand(
  directory,
  label,
  executable,
  args,
  { cwd, env, timeout, readOutput = true },
) {
  assert.match(label, /^[a-z0-9-]+$/u);
  assert.equal(typeof readOutput, "boolean");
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
  const outReceipt = fileReceipt(stdout),
    errReceipt = fileReceipt(stderr),
    row = {
      ...start,
      ended_at: new Date().toISOString(),
      child_pid: result.pid ?? null,
      status: result.status,
      signal: result.signal,
      error: result.error?.message ?? null,
      stdout_bytes: outReceipt.bytes,
      stdout_sha256: outReceipt.sha256,
      stderr_bytes: errReceipt.bytes,
      stderr_sha256: errReceipt.sha256,
    };
  append(directory, { event: "end", ...row });
  return {
    row,
    stdout: readOutput ? readFileSync(stdout, "utf8") : undefined,
    stderr: readOutput ? readFileSync(stderr, "utf8") : undefined,
  };
}
