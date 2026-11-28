import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const configuredObserver = process.env.PATINA_NATIVE_RESOURCE_OBSERVER;
assert.ok(
  configuredObserver,
  "execute this hosted control after the source-owned Rust observer build",
);
const observer: string = configuredObserver;

function run(root: string, name: string, command: string[]) {
  const receipt = join(root, `${name}.json`),
    stdout = join(root, `${name}.stdout`),
    stderr = join(root, `${name}.stderr`);
  const result = spawnSync(observer, [receipt, stdout, stderr, ...command], {
    encoding: "utf8",
    timeout: 30_000,
  });
  return {
    status: result.status,
    receipt: JSON.parse(readFileSync(receipt, "utf8")),
    stdout: readFileSync(stdout, "utf8"),
    stderr: readFileSync(stderr, "utf8"),
  };
}

await test("an invalid OS resource selector preserves errno and cannot produce zero-success counters", () => {
  const result = spawnSync(observer, ["--invalid-resource-selector"], {
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /os error 22/u);
});

await test("each fresh resource observer owns one exact waited child and no prior child counters", () => {
  const root = mkdtempSync(join(os.tmpdir(), "patina-child-resource-"));
  try {
    const pids = [];
    for (const name of ["actual", "again"]) {
      const actual = run(root, name, [
        process.execPath,
        "-e",
        "process.stdout.write(JSON.stringify({pid:process.pid}));",
      ]);
      assert.equal(actual.status, 0);
      assert.equal(actual.receipt.returncode, 0);
      assert.equal(actual.receipt.child_pid, JSON.parse(actual.stdout).pid);
      assert.notEqual(actual.receipt.child_pid, actual.receipt.observer_pid);
      assert.equal(actual.receipt.launch_error, null);
      assert.equal(actual.receipt.signal, null);
      assert.equal(actual.receipt.observer, "rust-libc-getrusage");
      assert.equal(Object.keys(actual.receipt.before).length, 16);
      for (const value of Object.values(actual.receipt.before)) assert.equal(Number(value), 0);
      assert.ok(BigInt(actual.receipt.wall_ns) > 0n);
      assert.ok(BigInt(actual.receipt.rss_kib) > 0n);
      assert.ok(BigInt(actual.receipt.cpu_user_us) + BigInt(actual.receipt.cpu_system_us) > 0n);
      assert.equal(actual.receipt.after.ru_maxrss, actual.receipt.rss_kib);
      pids.push(actual.receipt.observer_pid, actual.receipt.child_pid);
    }
    assert.equal(new Set(pids).size, 4);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

await test("a missing executable retains OS failure and cannot fabricate an accepted child", () => {
  const root = mkdtempSync(join(os.tmpdir(), "patina-child-missing-"));
  try {
    const refused = run(root, "missing", [join(root, "does-not-exist")]);
    assert.equal(refused.status, 1);
    assert.equal(refused.receipt.returncode, null);
    assert.equal(refused.receipt.child_pid, null);
    assert.equal(refused.stdout, "");
    assert.equal(refused.receipt.launch_error.type, "NotFound");
    assert.equal(refused.receipt.launch_error.errno, 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

await test("nonzero and signalled children keep their real failure status and complete raw counters", () => {
  const root = mkdtempSync(join(os.tmpdir(), "patina-child-failed-"));
  try {
    const failed = run(root, "failed", [
      process.execPath,
      "-e",
      "process.stderr.write('expected failure');process.exit(7);",
    ]);
    assert.equal(failed.status, 1);
    assert.equal(failed.receipt.returncode, 7);
    assert.equal(failed.receipt.signal, null);
    assert.equal(failed.stderr, "expected failure");
    const signalled = run(root, "signalled", [
      process.execPath,
      "-e",
      "process.kill(process.pid,'SIGKILL');",
    ]);
    assert.equal(signalled.status, 1);
    assert.equal(signalled.receipt.returncode, null);
    assert.equal(signalled.receipt.signal, 9);
    assert.ok(signalled.receipt.child_pid > 0);
    for (const packet of [failed.receipt, signalled.receipt]) {
      assert.equal(Object.keys(packet.after).length, 16);
      assert.ok(BigInt(packet.cpu_user_us) + BigInt(packet.cpu_system_us) > 0n);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

await test("a stale receipt is never overwritten into apparent success", () => {
  const root = mkdtempSync(join(os.tmpdir(), "patina-child-stale-"));
  try {
    const receipt = join(root, "stale.json");
    writeFileSync(receipt, '{"stale":true}\n');
    const actual = run(root, "stale", [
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
