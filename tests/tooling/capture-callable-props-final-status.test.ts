/** Finite persistence controls; no compiler, product or Linux child runs here. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { saveFinalDeadlineStatus } from "../../tools/support/compat/github/capture-callable-props-final-status.ts";
import type { CaptureDeadline } from "../../tools/support/compat/github/capture-callable-props-process.ts";

function temporary(t: TestContext): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "callable-final-status-unit-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
test("a deadline crossing during final-status fsync is retained in one separate witness", (t) => {
  const root = temporary(t),
    originalOpen = fs.openSync,
    originalSync = fs.fsyncSync;
  const opened: string[] = [];
  let statusFd = -1,
    remaining = 1_000;
  fs.openSync = (file, flags, mode) => {
    const fd = originalOpen(file, flags, mode);
    opened.push(String(file));
    if (file === path.join(root, "final-status.json")) statusFd = fd;
    return fd;
  };
  fs.fsyncSync = (fd) => {
    originalSync(fd);
    if (fd === statusFd) remaining = -1;
  };
  const deadline: CaptureDeadline = { epochMs: Date.now() + 1_000, remainingMs: () => remaining };
  const failures: string[] = [];
  try {
    saveFinalDeadlineStatus(root, deadline, failures);
  } finally {
    fs.openSync = originalOpen;
    fs.fsyncSync = originalSync;
  }
  const earlyBytes = fs.readFileSync(path.join(root, "final-status.json"));
  const early = JSON.parse(earlyBytes.toString("utf8")) as { status: string; failures: string[] };
  const witness = JSON.parse(
    fs.readFileSync(path.join(root, "final-deadline-witness.json"), "utf8"),
  ) as Record<string, unknown>;
  assert.equal(early.status, "OBSERVED");
  assert.deepEqual(early.failures, []);
  assert.equal(witness.deadlineExceededAtCheck, true);
  assert.equal(witness.remainingMsAtCheck, -1);
  assert.deepEqual(witness.failuresAtCheck, ["capture-deadline-exceeded-after-final-status"]);
  assert.equal(witness.terminalCommandExitRequired, true);
  assert.equal(witness.qualified, false);
  assert.ok(failures.includes("capture-deadline-exceeded-after-final-status"));
  assert.ok(failures.includes("capture-deadline-exceeded-after-final-deadline-witness"));
  assert.deepEqual(opened, [
    path.join(root, "final-status.json"),
    path.join(root, "final-deadline-witness.json"),
  ]);
  assert.throws(() => saveFinalDeadlineStatus(root, deadline, failures));
  assert.deepEqual(fs.readFileSync(path.join(root, "final-status.json")), earlyBytes);
});
test("the witness describes its pre-write check and late witness fsync still fails the caller", (t) => {
  const root = temporary(t),
    originalOpen = fs.openSync,
    originalSync = fs.fsyncSync;
  let witnessFd = -1,
    remaining = 1_000;
  fs.openSync = (file, flags, mode) => {
    const fd = originalOpen(file, flags, mode);
    if (file === path.join(root, "final-deadline-witness.json")) witnessFd = fd;
    return fd;
  };
  fs.fsyncSync = (fd) => {
    originalSync(fd);
    if (fd === witnessFd) remaining = -1;
  };
  const failures: string[] = [];
  try {
    saveFinalDeadlineStatus(
      root,
      { epochMs: Date.now() + 1_000, remainingMs: () => remaining },
      failures,
    );
  } finally {
    fs.openSync = originalOpen;
    fs.fsyncSync = originalSync;
  }
  const witness = JSON.parse(
    fs.readFileSync(path.join(root, "final-deadline-witness.json"), "utf8"),
  ) as Record<string, unknown>;
  assert.equal(witness.phase, "after-final-status-fsync-before-witness-write");
  assert.equal(witness.deadlineExceededAtCheck, false);
  assert.equal(witness.terminalCommandExitRequired, true);
  assert.equal("status" in witness, false);
  assert.deepEqual(failures, ["capture-deadline-exceeded-after-final-deadline-witness"]);
});
test("a refused witness write preserves existing bytes and forces caller failure without retry", (t) => {
  const root = temporary(t),
    witness = path.join(root, "final-deadline-witness.json");
  const original = "prior witness bytes\n";
  fs.writeFileSync(witness, original);
  const failures: string[] = [];
  saveFinalDeadlineStatus(
    root,
    { epochMs: Date.now() + 1_000, remainingMs: () => 1_000 },
    failures,
  );
  assert.deepEqual(failures, ["final-deadline-witness-save-failed"]);
  assert.equal(fs.readFileSync(witness, "utf8"), original);
});
