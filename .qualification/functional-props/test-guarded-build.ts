/** Synthetic adapter controls only: no Cargo, native binary or observer activation credit. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { ObserverBudget } from "../../.github/actions/qualify-normal-observer/budget.ts";
import type { CommandCapture } from "../../.github/actions/qualify-normal-observer/command.ts";
import { admitCargoOutput, admitGuardedCapture, guardedPayloadMs } from "./build-capture.ts";
import { object, readJson, sha } from "./protocol.ts";

function fixture(run: (root: string, prefix: string, outcome: CommandCapture) => void): void {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "synthetic-guarded-build-"));
  const prefix = path.join(root, "build");
  const direct = {
    status: 0,
    signal: null,
    error: null,
    nativeError: null,
    directClosed: true,
    pid: 12345,
    elapsedNs: 1000,
    clockId: "node-hrtime-before-payload-spawn-to-direct-close-v1" as const,
    residualAtClose: false,
  };
  const outcome: CommandCapture = {
    command: ["synthetic-command-not-executed"],
    rawDirectory: prefix + ".guardian",
    stdoutFile: prefix + ".jsonl",
    stderrFile: prefix + ".stderr",
    direct,
    group: {
      ...direct,
      timeoutMs: 62000,
      executionTimeoutMs: 60000,
      cleanupReserveMs: 2000,
      finalization: { residualAtClose: false, killAttempted: false, confirmed: true, error: null },
      hookErrors: { onSpawn: null, onDirectClose: null },
    },
    captureIssues: [],
    completedAtMs: 123,
  };
  fs.writeFileSync(outcome.stdoutFile, '{"reason":"build-finished","success":true}\n');
  fs.writeFileSync(outcome.stderrFile, "");
  try {
    run(root, prefix, outcome);
  } finally {
    fs.rmSync(root, { recursive: true });
  }
}

test("guarded build adapters retain nonzero, residual, terminal and missing-stream outcomes before refusal", () => {
  for (const change of [
    (value: CommandCapture) => {
      value.direct!.status = 1;
      value.group!.status = 1;
    },
    (value: CommandCapture) => {
      value.direct!.status = 17;
      value.group!.status = 17;
    },
    (value: CommandCapture) => {
      value.direct!.signal = "SIGTERM";
      value.direct!.status = null;
    },
    (value: CommandCapture) => {
      value.group!.residualAtClose = true;
      value.group!.finalization.killAttempted = true;
    },
    (value: CommandCapture) => {
      value.captureIssues.push("guardian terminal missing");
      value.group = null;
    },
    (value: CommandCapture) => {
      value.captureIssues.push("direct status unavailable");
      value.direct = null;
      value.group = null;
    },
    (value: CommandCapture) => {
      fs.rmSync(value.stdoutFile);
    },
  ])
    fixture((root, prefix, outcome) => {
      change(outcome);
      assert.throws(() => admitGuardedCapture(outcome, root, prefix));
      const receipt = object(readJson(prefix + ".process.json"));
      assert.deepEqual(receipt.guardian, outcome);
      assert.equal(receipt.status, outcome.direct?.status ?? null);
      assert.equal(receipt.signal, outcome.direct?.signal ?? null);
      assert.equal(object(receipt.stderr).sha256, sha(fs.readFileSync(outcome.stderrFile)));
      if (!fs.existsSync(outcome.stdoutFile))
        assert.equal(typeof object(receipt.stdout).error, "string");
    });
});

test("guarded successful status and all raw bytes precede exact UTF8 and every-line Cargo admission", () => {
  for (const stdout of [
    Buffer.from([255]),
    Buffer.from(
      '[crate] cargo:rerun-if-changed=build.rs\n{"reason":"build-finished","success":true}\n',
    ),
    Buffer.from('{"reason":"build-finished","success":true}\nnot JSON\n'),
  ])
    fixture((root, prefix, outcome) => {
      fs.writeFileSync(outcome.stdoutFile, stdout);
      const captured = admitGuardedCapture(outcome, root, prefix);
      assert.throws(() => admitCargoOutput(captured.stdout, captured.stderr));
      assert.deepEqual(fs.readFileSync(outcome.stdoutFile), stdout);
      assert.equal(object(readJson(prefix + ".process.json")).status, 0);
      assert.equal(
        captured.processReceipt.sha256,
        sha(fs.readFileSync(captured.processReceipt.path)),
      );
    });
  fixture((root, prefix, outcome) => {
    const captured = admitGuardedCapture(outcome, root, prefix);
    assert.deepEqual(admitCargoOutput(captured.stdout, captured.stderr), [
      { reason: "build-finished", success: true },
    ]);
    fs.writeFileSync(outcome.stderrFile, Buffer.from([255]));
    const invalidStderr = admitGuardedCapture(outcome, root, prefix + "-stderr");
    assert.throws(() => admitCargoOutput(invalidStderr.stdout, invalidStderr.stderr));
  });
});

test("guarded build windows retain the shared deadline reserve and metadata or Cargo caps", () => {
  const now = 100000;
  const budget: ObserverBudget = {
    schema: 1,
    startedAtMs: now,
    workDeadlineMs: now + 47 * 60000,
    captureDeadlineMs: now + 49 * 60000,
    archiveDeadlineMs: now + 52 * 60000,
    uploadDeadlineMs: now + 57 * 60000,
    run: "synthetic",
    attempt: "synthetic",
    profile: "ci-opt",
    actionRef: "0".repeat(40),
    driverSha: "0".repeat(40),
    actionRepository: "synthetic-not-admitted",
    ownerFiles: {},
    node: { version: "synthetic", executable: "not-executed", sha256: "0".repeat(64) },
    roots: {
      budget: "/synthetic",
      build: "/synthetic",
      preflight: "/synthetic",
      policy: "/synthetic",
      upload: "/synthetic",
    },
  };
  assert.equal(guardedPayloadMs(budget, 1800000, now), 1800000);
  assert.equal(guardedPayloadMs(budget, 60000, now), 60000);
  assert.equal(guardedPayloadMs({ ...budget, workDeadlineMs: now + 50000 }, 60000, now), 35000);
  assert.equal(guardedPayloadMs({ ...budget, workDeadlineMs: now + 15001 }, 1800000, now), 1);
  for (const deadline of [now + 15000, now, Number.NaN, Number.POSITIVE_INFINITY])
    assert.throws(() => guardedPayloadMs({ ...budget, workDeadlineMs: deadline }, 60000, now));
});
