/** Runtime guards for retained shipping outcomes; never assert a parsed value into a type. */
import assert from "node:assert/strict";
import { constants } from "node:os";
import { object, strings, environment } from "./guardian-schema.ts";
export type CaptureRecord = {
  startedAt: string;
  finishedAt: string;
  command: { executable: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv };
  supervisor: {
    executable: string;
    args: string[];
    timeoutMs: number;
    totalOwnedProcessGroup: boolean;
  };
  pid: number | null;
  child: { status: number | null; signal: NodeJS.Signals | null; error: string | null };
  nanos: number;
  forced: string | null;
  closed: boolean;
  residualGroupAfterClose: boolean;
  groupQuiescent: boolean;
  cleanupErrors: string[];
  stdoutSha256: string;
  stderrSha256: string;
};
export function captureRecord(v: unknown): asserts v is CaptureRecord {
  object(v);
  for (const k of ["startedAt", "finishedAt", "stdoutSha256", "stderrSha256"])
    assert.equal(typeof v[k], "string");
  for (const k of ["stdoutSha256", "stderrSha256"])
    assert.ok(typeof v[k] === "string" && /^[a-f0-9]{64}$/.test(v[k]));
  object(v.command);
  assert.equal(typeof v.command.executable, "string");
  assert.equal(typeof v.command.cwd, "string");
  strings(v.command.args);
  environment(v.command.env);
  object(v.supervisor);
  assert.equal(typeof v.supervisor.executable, "string");
  strings(v.supervisor.args);
  assert.ok(Number.isSafeInteger(v.supervisor.timeoutMs) && Number(v.supervisor.timeoutMs) > 0);
  assert.equal(v.supervisor.totalOwnedProcessGroup, true);
  assert.ok(v.pid === null || (Number.isSafeInteger(v.pid) && Number(v.pid) > 1));
  object(v.child);
  assert.ok(v.child.status === null || Number.isSafeInteger(v.child.status));
  assert.ok(
    v.child.signal === null ||
      (typeof v.child.signal === "string" && Object.hasOwn(constants.signals, v.child.signal)),
  );
  assert.ok(v.child.error === null || typeof v.child.error === "string");
  assert.ok(v.forced === null || typeof v.forced === "string");
  assert.ok(Number.isSafeInteger(v.nanos) && Number(v.nanos) >= 0);
  strings(v.cleanupErrors);
  for (const k of ["closed", "residualGroupAfterClose", "groupQuiescent"])
    assert.equal(typeof v[k], "boolean");
}
