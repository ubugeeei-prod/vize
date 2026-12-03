/** Monotonic deadline fault controls only; raw native outcome and elapsed clock remain unchanged. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  runOwnedProcess,
  type DirectProcessOutcome,
} from "../../tools/benchmarks/scripts/tsrx-observation/owned-process-group.ts";
import { requireGuardianAdmission } from "../../tools/benchmarks/scripts/tsrx-observation/retained-process-capture.ts";

function fixture() {
  const evidence = process.env.TSRX_OWNED_DEADLINE_EVIDENCE;
  if (evidence) fs.mkdirSync(evidence, { recursive: true });
  const root = fs.mkdtempSync(join(evidence ?? tmpdir(), "tsrx-elapsed-deadline-"));
  const stdout = join(root, "stdout.bin"),
    stderr = join(root, "stderr.bin");
  const stdoutFd = fs.openSync(stdout, "wx"),
    stderrFd = fs.openSync(stderr, "wx");
  return {
    root,
    stdout,
    stderr,
    stdoutFd,
    stderrFd,
    cleanup() {
      fs.closeSync(stdoutFd);
      fs.closeSync(stderrFd);
      if (!evidence) fs.rmSync(root, { recursive: true, force: true });
    },
  };
}
const command =
  "process.stdout.write(Buffer.from([255,0,65]));process.stderr.write(Buffer.from([254,0,66]));";
function assertNative(direct: Readonly<DirectProcessOutcome> | undefined) {
  assert(direct);
  assert.equal(direct.status, 0);
  assert.equal(direct.signal, null);
  assert.equal(direct.nativeError, null);
  assert.equal(direct.directClosed, true);
  assert.equal(direct.residualAtClose, false);
}
test("fake elapsed time refuses a late first close before the relative execution timer fires", async (t) => {
  const f = fixture();
  let clock = 0n,
    direct: Readonly<DirectProcessOutcome> | undefined;
  const mock = t.mock.method(process.hrtime, "bigint", () => clock);
  try {
    const result = await runOwnedProcess(process.execPath, ["-e", command], {
      cwd: f.root,
      env: {},
      timeoutMs: 1000,
      stdoutFd: f.stdoutFd,
      stderrFd: f.stderrFd,
      onSpawn() {
        clock = 900_000_000n;
      },
      onDirectClose(outcome) {
        direct = outcome;
        fs.writeFileSync(join(f.root, "direct.json"), JSON.stringify(outcome), { flag: "wx" });
      },
    });
    fs.writeFileSync(join(f.root, "group.json"), JSON.stringify(result));
    assertNative(direct);
    assert.equal(result.executionTimeoutMs, 750);
    assert.equal(result.elapsedNs, 900_000_000);
    assert.equal(result.elapsedNs, direct!.elapsedNs);
    assert.match(direct!.error ?? "", /ETIMEDOUT.*monotonic.*execution/u);
    assert.match(result.error ?? "", /ETIMEDOUT.*monotonic.*execution/u);
    assert.equal(
      result.finalization.killAttempted,
      false,
      "an absent group must not receive a late signal",
    );
    assert.throws(() => requireGuardianAdmission(0, result), /payload transport refused/u);
    assert.deepEqual(fs.readFileSync(f.stdout), Buffer.from([255, 0, 65]));
    assert.deepEqual(fs.readFileSync(f.stderr), Buffer.from([254, 0, 66]));
  } finally {
    mock.mock.restore();
    f.cleanup();
  }
});
test("fake elapsed total deadline refuses finish while preserving the earlier native close clock", async (t) => {
  const f = fixture();
  let clock = 0n,
    direct: Readonly<DirectProcessOutcome> | undefined;
  const mock = t.mock.method(process.hrtime, "bigint", () => clock);
  try {
    const result = await runOwnedProcess(process.execPath, ["-e", command], {
      cwd: f.root,
      env: {},
      timeoutMs: 1000,
      stdoutFd: f.stdoutFd,
      stderrFd: f.stderrFd,
      onSpawn() {
        clock = 100_000_000n;
      },
      onDirectClose(outcome) {
        direct = outcome;
        fs.writeFileSync(join(f.root, "direct.json"), JSON.stringify(outcome), { flag: "wx" });
        clock = 1_000_000_000n;
      },
    });
    fs.writeFileSync(join(f.root, "group.json"), JSON.stringify(result));
    assertNative(direct);
    assert.equal(direct!.error, null);
    assert.equal(result.elapsedNs, 100_000_000);
    assert.equal(result.elapsedNs, direct!.elapsedNs);
    assert.match(result.error ?? "", /ETIMEDOUT.*monotonic.*total/u);
    assert.equal(result.status, 0);
    assert.equal(result.signal, null);
    assert.equal(result.nativeError, null);
    assert.equal(result.finalization.confirmed, true);
    assert.throws(() => requireGuardianAdmission(0, result), /payload transport refused/u);
  } finally {
    mock.mock.restore();
    f.cleanup();
  }
});
test("actual blocked close hook cannot clear overdue total timers into a successful observation", async (t) => {
  const f = fixture();
  let direct: Readonly<DirectProcessOutcome> | undefined;
  const latePidCalls: Parameters<typeof process.kill>[] = [];
  const started = process.hrtime.bigint();
  try {
    const result = await runOwnedProcess(process.execPath, ["-e", command], {
      cwd: f.root,
      env: {},
      timeoutMs: 3000,
      stdoutFd: f.stdoutFd,
      stderrFd: f.stderrFd,
      onDirectClose(outcome) {
        direct = outcome;
        fs.writeFileSync(join(f.root, "direct.json"), JSON.stringify(outcome), { flag: "wx" });
        t.mock.method(process, "kill", (...args: Parameters<typeof process.kill>) => {
          latePidCalls.push(args);
          throw new Error("post-ABSENT PID reuse probe or signal refused by control");
        });
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3100);
      },
    });
    const elapsed = Number(process.hrtime.bigint() - started);
    fs.writeFileSync(
      join(f.root, "group.json"),
      JSON.stringify({ result, controlElapsedNs: elapsed }),
    );
    assertNative(direct);
    assert.equal(direct!.error, null);
    assert(elapsed >= 3_000_000_000);
    assert(result.elapsedNs !== null && result.elapsedNs < result.executionTimeoutMs * 1e6);
    assert.equal(result.elapsedNs, direct!.elapsedNs);
    assert.equal(result.status, 0);
    assert.equal(result.signal, null);
    assert.equal(result.nativeError, null);
    assert.match(result.error ?? "", /ETIMEDOUT.*monotonic.*total/u);
    assert.deepEqual(latePidCalls, [], "confirmed absence must never be re-probed after the hook");
    assert.throws(() => requireGuardianAdmission(0, result), /payload transport refused/u);
    assert.deepEqual(fs.readFileSync(f.stdout), Buffer.from([255, 0, 65]));
    assert.deepEqual(fs.readFileSync(f.stderr), Buffer.from([254, 0, 66]));
  } finally {
    t.mock.restoreAll();
    f.cleanup();
  }
});
