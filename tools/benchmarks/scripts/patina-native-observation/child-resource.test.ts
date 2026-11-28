import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  authenticateReady,
  captureResource,
  createReadinessGate,
  type ResourceCustody,
} from "./owned-resource.ts";

const configuredObserver = process.env.PATINA_NATIVE_RESOURCE_OBSERVER;
assert.ok(configuredObserver, "execute hosted controls after the source-owned Rust observer build");
const observer: string = configuredObserver;
const driverHash = process.env.PATINA_NATIVE_RESOURCE_DRIVER_SHA256;
const dependencySource = process.env.PATINA_NATIVE_RESOURCE_SOURCE_SHA;
assert.ok(driverHash && dependencySource);
const custody: ResourceCustody = { driverHash, dependencySource };

async function run(
  root: string,
  name: string,
  command: string[],
  mode = "observe",
  options: { timeout?: number; nonce?: string | null } = {},
) {
  const receipt = join(root, `${name}.json`),
    stdout = join(root, `${name}.stdout`),
    stderr = join(root, `${name}.stderr`);
  const capture = await captureResource(
    observer,
    [receipt, stdout, stderr, mode, ...command],
    join(root, `${name}.observer`),
    custody,
    { timeout: 30_000, ...options },
  );
  return {
    capture,
    status: capture.status,
    file: receipt,
    receipt: existsSync(receipt) ? JSON.parse(readFileSync(receipt, "utf8")) : null,
    stdout: existsSync(stdout) ? readFileSync(stdout, "utf8") : "",
    stderr: existsSync(stderr) ? readFileSync(stderr, "utf8") : "",
    helperStderr: readFileSync(join(root, `${name}.observer.stderr`), "utf8"),
  };
}

await test("fresh supervisors prove actual PID/PGID/SID before one waited child and zero prior counters", async () => {
  const root = mkdtempSync(join(os.tmpdir(), "patina-child-resource-"));
  try {
    const pids = new Set<number>();
    for (const name of ["actual", "again"]) {
      const actual = await run(root, name, [
        process.execPath,
        "-e",
        "process.stdout.write(JSON.stringify({pid:process.pid}));",
      ]);
      assert.equal(actual.status, 0, actual.helperStderr);
      assert.equal(actual.capture.protocol_error, null);
      assert.ok(actual.capture.ready);
      assert.equal(actual.receipt.returncode, 0);
      assert.equal(actual.receipt.child_pid, JSON.parse(actual.stdout).pid);
      assert.equal(actual.receipt.observer_pid, actual.capture.pid);
      assert.equal(actual.receipt.process_group_id, actual.capture.pid);
      assert.equal(actual.receipt.session_id, actual.capture.pid);
      assert.equal(actual.receipt.parent_pid, process.pid);
      assert.equal(actual.receipt.nonce, actual.capture.nonce);
      assert.notEqual(actual.receipt.child_pid, actual.receipt.observer_pid);
      assert.equal(actual.receipt.launch_error, null);
      assert.equal(actual.receipt.signal, null);
      assert.equal(Object.keys(actual.receipt.before).length, 16);
      for (const value of Object.values(actual.receipt.before)) assert.equal(Number(value), 0);
      assert.ok(BigInt(actual.receipt.wall_ns) > 0n);
      assert.ok(BigInt(actual.receipt.rss_kib) > 0n);
      assert.ok(BigInt(actual.receipt.cpu_user_us) + BigInt(actual.receipt.cpu_system_us) > 0n);
      assert.equal(actual.receipt.after.ru_maxrss, actual.receipt.rss_kib);
      const ready = actual.capture.ready;
      const expected = () => ({
        ...custody,
        nonce: ready.nonce,
        helperPid: ready.observer_pid,
        callerPid: process.pid,
      });
      const line = readFileSync(`${actual.file}.ready.json`, "utf8");
      for (const stopDuringVerification of [false, true]) {
        let acknowledgements = 0,
          verifications = 0;
        const gate = createReadinessGate(
          expected,
          (queued) => {
            verifications++;
            assert.equal(queued, line);
            if (stopDuringVerification) gate.stop();
          },
          () => acknowledgements++,
        );
        if (!stopDuringVerification) gate.stop();
        // Replay a genuine hosted helper packet after cleanup has started,
        // including a stop between file verification and acknowledgement.
        gate.accept(line);
        assert.equal(gate.stopped, true);
        assert.equal(gate.ready, undefined);
        assert.equal(acknowledgements, 0);
        assert.equal(verifications, stopDuringVerification ? 1 : 0);
      }
      for (const field of ["observer_pid", "parent_pid", "process_group_id", "session_id"] as const)
        assert.throws(() =>
          authenticateReady(
            { ...ready, [field]: ready[field] + 1 },
            {
              ...custody,
              nonce: ready.nonce,
              helperPid: ready.observer_pid,
              callerPid: process.pid,
            },
          ),
        );
      const forgedNonce = `${ready.nonce.startsWith("0") ? "1" : "0"}${ready.nonce.slice(1)}`;
      assert.throws(() =>
        authenticateReady(
          { ...ready, nonce: forgedNonce },
          { ...custody, nonce: ready.nonce, helperPid: ready.observer_pid, callerPid: process.pid },
        ),
      );
      pids.add(actual.receipt.observer_pid);
      pids.add(actual.receipt.child_pid);
    }
    assert.equal(pids.size, 4);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

await test("invalid OS selector preserves EINVAL and cannot produce zero-success counters", async () => {
  const root = mkdtempSync(join(os.tmpdir(), "patina-child-selector-"));
  try {
    const actual = await run(root, "invalid", [], "invalid-selector");
    assert.equal(actual.status, 1);
    assert.ok(actual.capture.ready);
    assert.match(actual.helperStderr, /os error 22/u);
    assert.equal(actual.receipt, null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

await test("supervisor launch failure has no authenticated group or target", async () => {
  const root = mkdtempSync(join(os.tmpdir(), "patina-supervisor-missing-"));
  try {
    const actual = await captureResource(join(root, "missing"), [], join(root, "launch"), custody, {
      timeout: 1_000,
    });
    assert.notEqual(actual.status, 0);
    assert.match(actual.error ?? "", /ENOENT/u);
    assert.equal(actual.pid, null);
    assert.equal(actual.ready, null);
    assert.notEqual(actual.cleanup, "authenticated-group");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

await test("pre-ready timeout terminates only the owned supervisor and authorizes no target", async () => {
  const root = mkdtempSync(join(os.tmpdir(), "patina-pre-ready-timeout-"));
  try {
    const actual = await run(root, "timeout", [], "pre-ready-timeout", { timeout: 50 });
    assert.equal(actual.capture.timed_out, true);
    assert.equal(actual.capture.ready, null);
    assert.equal(actual.capture.cleanup, "owned-child");
    assert.equal(actual.capture.cleanup_error, null);
    assert.equal(actual.receipt, null);
    assert.equal(existsSync(`${actual.file}.ready.json`), false);
    assert.equal(existsSync(join(root, "timeout.stdout")), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

await test("missing nonce and forged readiness cannot start a target or authorize caller-group cleanup", async () => {
  const root = mkdtempSync(join(os.tmpdir(), "patina-missing-nonce-"));
  try {
    const marker = join(root, "target-started");
    const command = [
      process.execPath,
      "-e",
      `require('node:fs').writeFileSync(${JSON.stringify(marker)},'started');`,
    ];
    const missing = await run(root, "missing", command, "observe", { nonce: null });
    assert.equal(missing.status, 1);
    assert.match(missing.helperStderr, /missing resource nonce/u);
    assert.equal(missing.capture.ready, null);
    assert.equal(missing.capture.cleanup, "owned-child");
    assert.equal(existsSync(marker), false);
    const forged =
      JSON.stringify({ observer_pid: process.pid, process_group_id: process.pid }) + "\n";
    writeFileSync(join(root, "forged.json.ready.json"), forged);
    const refused = await run(root, "forged", command);
    assert.equal(refused.status, 1);
    assert.equal(refused.capture.ready, null);
    assert.equal(refused.capture.cleanup, "owned-child");
    assert.equal(existsSync(marker), false);
    assert.equal(readFileSync(join(root, "forged.json.ready.json"), "utf8"), forged);
    assert.equal(process.kill(process.pid, 0), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

await test("missing target, nonzero exit and SIGKILL preserve actual failures and full raw counters", async () => {
  const root = mkdtempSync(join(os.tmpdir(), "patina-child-failed-"));
  try {
    const missing = await run(root, "missing", [join(root, "does-not-exist")]);
    assert.equal(missing.status, 1);
    assert.equal(missing.receipt.returncode, null);
    assert.equal(missing.receipt.child_pid, null);
    assert.equal(missing.receipt.launch_error.errno, 2);
    const failed = await run(root, "failed", [
      process.execPath,
      "-e",
      "process.stderr.write('expected failure');process.exit(7);",
    ]);
    assert.equal(failed.status, 1);
    assert.equal(failed.receipt.returncode, 7);
    assert.equal(failed.receipt.signal, null);
    assert.equal(failed.stderr, "expected failure");
    const signalled = await run(root, "signalled", [
      process.execPath,
      "-e",
      "process.kill(process.pid,'SIGKILL');",
    ]);
    assert.equal(signalled.status, 1);
    assert.equal(signalled.receipt.returncode, null);
    assert.equal(signalled.receipt.signal, 9);
    for (const packet of [failed.receipt, signalled.receipt]) {
      assert.equal(Object.keys(packet.after).length, 16);
      assert.ok(BigInt(packet.cpu_user_us) + BigInt(packet.cpu_system_us) > 0n);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

await test("helper SIGKILL after readiness cleans the authenticated target group", async () => {
  const root = mkdtempSync(join(os.tmpdir(), "patina-helper-killed-"));
  try {
    const marker = join(root, "target.json");
    const script = `require('node:fs').writeFileSync(${JSON.stringify(marker)},JSON.stringify({pid:process.pid,parent:process.ppid}));process.kill(process.ppid,'SIGKILL');setInterval(()=>{},1000);`;
    const actual = await run(root, "killed", [process.execPath, "-e", script]);
    assert.equal(actual.capture.signal, "SIGKILL");
    assert.ok(actual.capture.ready);
    assert.equal(actual.capture.cleanup, "authenticated-group");
    assert.equal(actual.capture.cleanup_error, null);
    const target = JSON.parse(readFileSync(marker, "utf8"));
    assert.equal(target.parent, actual.capture.pid);
    const live = () => {
      try {
        return !/^State:\s+[ZX]/mu.test(readFileSync(`/proc/${target.pid}/status`, "utf8"));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
        throw error;
      }
    };
    for (let attempt = 0; attempt < 100 && live(); attempt++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(live(), false, "authenticated target remained live after cleanup");
    assert.equal(actual.receipt, null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

await test("a stale final resource receipt is never overwritten into apparent success", async () => {
  const root = mkdtempSync(join(os.tmpdir(), "patina-child-stale-"));
  try {
    writeFileSync(join(root, "stale.json"), '{"stale":true}\n');
    const actual = await run(root, "stale", [
      process.execPath,
      "-e",
      "process.stdout.write('fresh child');",
    ]);
    assert.equal(actual.status, 1);
    assert.deepEqual(actual.receipt, { stale: true });
    assert.equal(actual.stdout, "fresh child");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
