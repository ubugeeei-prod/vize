// Pure JSON/kernel-proof negative controls; no process or Linux syscalls.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { Commands } from "./protocol.ts";
import { retirement, tracerStatus } from "./retirement.ts";

const digest = "a".repeat(64);
const valid = () => ({
  schema: 1,
  supervisorPid: 42,
  tracerPid: 43,
  allChildrenReaped: true,
  kernelEchild: true,
  timedOut: true,
  configSha256: digest,
  errors: [],
  tracerReturnCode: -15,
  waits: [{ pid: 43, rawWaitStatus: 15, waitid: { pid: 43, code: 2, status: 15 } }],
});
test("complete owning wait preserves underlying signal separately from supervisor status", () => {
  const row = retirement(valid(), 42, digest);
  assert.deepEqual(tracerStatus(row), { status: null, signal: "SIGTERM" });
  assert(row.timedOut);
});
for (const [name, mutate] of [
  [
    "wrong supervisor",
    (row: ReturnType<typeof valid>) => {
      row.supervisorPid = 99;
    },
  ],
  [
    "same tracer",
    (row: ReturnType<typeof valid>) => {
      row.tracerPid = 42;
    },
  ],
  [
    "incomplete family",
    (row: ReturnType<typeof valid>) => {
      row.allChildrenReaped = false;
    },
  ],
  [
    "proc-only credit",
    (row: ReturnType<typeof valid>) => {
      row.kernelEchild = false;
    },
  ],
  [
    "foreign command config",
    (row: ReturnType<typeof valid>) => {
      row.configSha256 = "b".repeat(64);
    },
  ],
  [
    "missing tracer wait",
    (row: ReturnType<typeof valid>) => {
      row.waits = [];
    },
  ],
  [
    "different wait pid",
    (row: ReturnType<typeof valid>) => {
      row.waits[0]!.waitid.pid = 44;
    },
  ],
  [
    "exit status disagrees",
    (row: ReturnType<typeof valid>) => {
      row.tracerReturnCode = 0;
    },
  ],
  [
    "stopped child",
    (row: ReturnType<typeof valid>) => {
      row.waits[0]!.rawWaitStatus = 0x7f;
    },
  ],
  [
    "wrong waitid reason",
    (row: ReturnType<typeof valid>) => {
      row.waits[0]!.waitid.code = 1;
    },
  ],
  [
    "duplicate tracer wait",
    (row: ReturnType<typeof valid>) => {
      row.waits.push(row.waits[0]!);
    },
  ],
] as const)
  test("retirement authority rejects " + name, () => {
    const row = valid();
    mutate(row);
    assert.throws(() => retirement(row, 42, digest));
  });

test("undefined spawned PID cannot provide supervisor authority", () => {
  assert.throws(() => retirement({ ...valid(), supervisorPid: undefined }, undefined, digest));
});

test("missing retirement packet blocks harvest and every subsequent command", async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "scss-no-kernel-proof-")));
  try {
    let calls = 0;
    const fake = (() => {
      calls++;
      const child = new EventEmitter() as EventEmitter & { pid: number; kill: () => boolean };
      child.pid = 77;
      child.kill = () => true;
      queueMicrotask(() => child.emit("close", 0, null));
      return child;
    }) as unknown as typeof spawn;
    const commands = new Commands(root, 10_000, 20_000, fake);
    commands.backend = {
      python: "SYNTHETIC",
      strace: "SYNTHETIC",
      helper: "SYNTHETIC",
      bootId: "SYNTHETIC",
      expectedIdentity: {},
      images: [],
    };
    await assert.rejects(commands.run("missing", "NEVER_EXECUTED", [], root, {}, 1_000));
    assert.equal(commands.quiescent, false);
    assert.equal(calls, 1);
    await assert.rejects(commands.run("must-not-start", "NEVER_EXECUTED", [], root, {}, 1_000));
    assert.equal(calls, 1);
    assert(!fs.existsSync(path.join(root, "001-missing.end.json")));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
