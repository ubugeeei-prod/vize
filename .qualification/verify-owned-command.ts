/** Independent admission of an untimed direct outcome and its bounded owned group. */
import assert from "node:assert/strict";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { object, sha } from "./cache-campaign-schema.ts";
import { PAYLOAD_CLOCK_ID } from "./owned-process-group.ts";
import { strictUtf8 } from "./raw-bytes.ts";
export function verifyOwnedGroup(
  value: unknown,
  status: number,
  timeoutMs: number,
  pid?: unknown,
): Record<string, unknown> {
  object(value, "owned-group proof");
  assert(Number.isSafeInteger(value.pid) && Number(value.pid) > 1);
  if (pid !== undefined) assert.equal(value.pid, pid);
  assert(Number.isSafeInteger(value.elapsedNs) && Number(value.elapsedNs) > 0);
  const cleanupReserveMs = Math.min(2000, Math.floor(timeoutMs / 4));
  assert.deepEqual(value, {
    status,
    signal: null,
    error: null,
    nativeError: null,
    directClosed: true,
    pid: value.pid,
    elapsedNs: value.elapsedNs,
    clockId: PAYLOAD_CLOCK_ID,
    residualAtClose: false,
    timeoutMs,
    executionTimeoutMs: timeoutMs - cleanupReserveMs,
    cleanupReserveMs,
    finalization: { residualAtClose: false, killAttempted: false, confirmed: true, error: null },
    hookErrors: { onSpawn: null, onDirectClose: null },
  });
  return value;
}

export function verifyRawCommand(
  root: string,
  paths: { receipt: string; stdout: string; stderr: string },
  command: string[],
  cwd: string,
  timeoutMs: number,
) {
  const bytes = (path: string): Buffer => {
    const distance = relative(root, path);
    assert(
      distance && !isAbsolute(distance) && distance !== ".." && !distance.startsWith(`..${sep}`),
    );
    const info = lstatSync(path);
    assert(info.isFile() && !info.isSymbolicLink());
    assert.equal(realpathSync(path), join(realpathSync(root), distance));
    return readFileSync(path);
  };
  const json = (path: string): Record<string, unknown> => {
    const value: unknown = JSON.parse(strictUtf8(bytes(path)));
    object(value, "raw-command proof");
    return value;
  };
  const native = json(paths.receipt),
    group = verifyOwnedGroup(json(`${paths.receipt}.group-finalization.json`), 0, timeoutMs);
  assert.deepEqual(native.command, command);
  assert.equal(native.cwd, cwd);
  assert.equal(native.timeoutMs, timeoutMs);
  assert.equal(native.stdout, paths.stdout);
  assert.equal(native.stderr, paths.stderr);
  assert(Number.isSafeInteger(native.workDeadlineMs) && Number(native.workDeadlineMs) > 0);
  for (const field of [
    "status",
    "signal",
    "error",
    "nativeError",
    "directClosed",
    "pid",
    "elapsedNs",
    "clockId",
    "residualAtClose",
  ])
    assert.deepEqual(native[field], group[field], `raw direct ${field} differs from finalization`);
  const started = json(`${paths.receipt}.group-started.json`);
  const metadata = Object.fromEntries(
    [
      "command",
      "cwd",
      "environment",
      "startedAt",
      "workDeadlineMs",
      "timeoutMs",
      "stdout",
      "stderr",
    ].map((field) => [field, native[field]]),
  );
  assert.deepEqual(started, { ...metadata, processGroupId: group.pid });
  assert(typeof native.finishedAt === "string");
  const stdout = bytes(paths.stdout),
    stderr = bytes(paths.stderr);
  assert.deepEqual(json(`${paths.receipt}.streams.json`), {
    stdout: { path: paths.stdout, bytes: stdout.length, sha256: sha(stdout) },
    stderr: { path: paths.stderr, bytes: stderr.length, sha256: sha(stderr) },
  });
  return { native, group, stdout, stderr };
}
