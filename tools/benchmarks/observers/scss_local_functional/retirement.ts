import assert from "node:assert/strict";
import { constants } from "node:os";
export type Backend = {
  python: string;
  strace: string;
  helper: string;
  bootId: string;
  expectedIdentity: unknown;
  images: { path: string; bytes: number; sha256: string; mode: number }[];
};
export type Retirement = {
  schema: number;
  supervisorPid: number;
  tracerPid: number;
  allChildrenReaped: boolean;
  kernelEchild: boolean;
  timedOut: boolean;
  errors: string[];
  tracerReturnCode: number;
  configSha256: string;
  waits: {
    pid: number;
    rawWaitStatus: number;
    waitid: { pid: number; code: number; status: number };
  }[];
};
export function retirement(
  value: unknown,
  expectedPid: number | undefined,
  configSha256: string,
): Retirement {
  assert(value && typeof value === "object");
  const row = value as Retirement;
  assert(Number.isSafeInteger(expectedPid) && expectedPid! > 1, "actual owned supervisor PID");
  assert.equal(row.schema, 1);
  assert.equal(row.supervisorPid, expectedPid);
  assert.equal(row.configSha256, configSha256, "exact actual command configuration custody");
  assert(Number.isSafeInteger(row.tracerPid) && row.tracerPid > 1 && row.tracerPid !== expectedPid);
  assert.equal(
    row.allChildrenReaped,
    true,
    "no harvest without complete owning kernel child retirement",
  );
  assert.equal(row.kernelEchild, true, "proc scans never replace the owning waitid ECHILD");
  assert.equal(typeof row.timedOut, "boolean");
  assert(Array.isArray(row.errors) && row.errors.every((error) => typeof error === "string"));
  assert(Number.isInteger(row.tracerReturnCode));
  assert(Array.isArray(row.waits));
  for (const wait of row.waits) {
    assert(Number.isSafeInteger(wait.pid) && wait.pid > 1 && Number.isInteger(wait.rawWaitStatus));
    assert.notEqual(wait.pid, expectedPid, "supervisor cannot reap itself");
    assert(wait.rawWaitStatus >= 0 && wait.rawWaitStatus <= 0xffff);
    assert.equal(wait.waitid.pid, wait.pid);
    const signal = wait.rawWaitStatus & 0x7f;
    assert.notEqual(signal, 0x7f, "WEXITED authority cannot be a stopped child");
    assert.equal(wait.waitid.code, signal === 0 ? 1 : wait.rawWaitStatus & 0x80 ? 3 : 2);
    assert.equal(wait.waitid.status, signal || (wait.rawWaitStatus >> 8) & 0xff);
    if (wait.pid === row.tracerPid)
      assert.equal(row.tracerReturnCode, signal ? -signal : (wait.rawWaitStatus >> 8) & 0xff);
  }
  assert.equal(row.waits.filter((wait) => wait.pid === row.tracerPid).length, 1);
  assert(
    row.waits.some((wait) => wait.pid === row.tracerPid),
    "actual owning tracer wait required",
  );
  return row;
}
export function tracerStatus(row: Retirement): { status: number | null; signal: string | null } {
  const code = row.tracerReturnCode;
  if (code >= 0) return { status: code, signal: null };
  const signal = Object.entries(constants.signals).find(([, number]) => number === -code)?.[0];
  assert(signal, "unknown actual terminating signal");
  return { status: null, signal };
}
