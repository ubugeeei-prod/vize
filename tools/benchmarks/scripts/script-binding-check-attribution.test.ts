import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { snapshotObservationCache } from "./observation-cache-snapshot.ts";
import { checkerExecutions, rootCallgrind } from "./script-binding-check-attribution.ts";

void test("process census accepts successful checker execs, preserves width and traced lifetime", () => {
  const trace = [
    '100.000 execve("/checker", ["/checker", "--version"], 0x123 /* 4 vars */) = 0 <0.001>',
    '100.100 execve("/missing", ["/missing"], 0x123 /* 4 vars */) = -1 ENOENT',
    '101.200 execve("/checker", ["/checker", "--checkers", "8", "--project", "/tmp/root/config with spaces.json"], 0x123 /* 4 vars */) = 0 <0.002>',
    "104.200 +++ exited with 1 +++",
  ].join("\n");
  const rows = checkerExecutions(trace, "/checker");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].checkers, 8);
  assert.equal(rows[0].project, "/tmp/root/config with spaces.json");
  assert.equal(rows[0].tracedLifetimeSeconds, 3);
  assert.equal(rows[0].exitStatus, 1);
  assert.deepEqual(checkerExecutions(trace, "/different"), []);
  assert.throws(() => checkerExecutions(trace.replace('"8"', '"0"'), "/checker"));
  const unfinished = checkerExecutions(trace.split("\n").slice(0, -1).join("\n"), "/checker");
  assert.equal(unfinished[0].exitedUnixSeconds, null);
});

void test("cache custody copies original bytes and records symlinks without following them", () => {
  const dir = mkdtempSync(join(tmpdir(), "vize-cache-custody-test-"));
  try {
    const root = join(dir, "cache"),
      snapshot = join(dir, "snapshot");
    mkdirSync(join(root, "canon"), { recursive: true });
    writeFileSync(join(root, "canon", "雪.ts"), "const x = '🌸';\n");
    writeFileSync(join(dir, "outside-secret"), "must not be copied");
    symlinkSync(join(dir, "outside-secret"), join(root, "dependency"));
    const manifest = snapshotObservationCache(root, snapshot);
    assert.equal(manifest.files.length, 1);
    assert.equal(manifest.links.length, 1);
    assert.equal(
      readFileSync(join(snapshot, "blobs", manifest.files[0].sha256), "utf8"),
      "const x = '🌸';\n",
    );
    assert.throws(() => snapshotObservationCache(root, snapshot));
    assert.throws(() => snapshotObservationCache(root, join(root, "nested")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

void test("root profile selection excludes child dumps and rejects a mismatched PID", () => {
  const dir = mkdtempSync(join(tmpdir(), "vize-root-profile-test-"));
  try {
    writeFileSync(join(dir, "callgrind.12"), "pid: 12\nevents: Ir\nsummary: 123\n");
    writeFileSync(join(dir, "callgrind.13"), "pid: 13\nevents: Ir\nsummary: 999999\n");
    const stderr = "==12== Callgrind, a call-graph generating cache profiler\n";
    assert.equal(rootCallgrind(dir, stderr).instructions, 123);
    writeFileSync(join(dir, "callgrind.12"), "pid: 13\nevents: Ir\nsummary: 123\n");
    assert.throws(() => rootCallgrind(dir, stderr));
    assert.throws(() => rootCallgrind(dir, "profiler never started"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
