import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertCacheEviction,
  requestedOsCacheEviction,
  type CacheEviction,
} from "../../tools/benchmarks/scripts/typecheck-owned-os-cache.ts";

const accepted: CacheEviction = {
  method: "Linux sync then drop_caches=3",
  outsideMeasuredInterval: true,
  commands: [
    { command: ["/usr/bin/sync"], status: 0, signal: null, error: null, stdout: "", stderr: "" },
    {
      command: ["/usr/bin/sudo", "-n", "/usr/bin/tee", "/proc/sys/vm/drop_caches"],
      status: 0,
      signal: null,
      error: null,
      stdout: "3\n",
      stderr: "",
    },
  ],
};

test("OS cache eviction is explicit and cannot silently accept an unknown policy", () => {
  assert.equal(requestedOsCacheEviction({}), false);
  assert.equal(requestedOsCacheEviction({ VIZE_PAIR_DROP_OS_CACHES: "0" }), false);
  assert.equal(requestedOsCacheEviction({ VIZE_PAIR_DROP_OS_CACHES: "1" }), true);
  for (const value of ["true", "false", "", "3"])
    assert.throws(() => requestedOsCacheEviction({ VIZE_PAIR_DROP_OS_CACHES: value }));
});

test("failed, partial or different evictions never qualify a cold sample", () => {
  assertCacheEviction(accepted);
  for (const mutate of [
    (r: CacheEviction) => {
      r.commands.pop();
    },
    (r: CacheEviction) => {
      r.commands[0]!.status = 1;
    },
    (r: CacheEviction) => {
      r.commands[1]!.status = 1;
    },
    (r: CacheEviction) => {
      r.commands[1]!.signal = "SIGTERM";
    },
    (r: CacheEviction) => {
      r.commands[1]!.error = "EACCES";
    },
    (r: CacheEviction) => {
      r.commands[1]!.stderr = "permission denied";
    },
    (r: CacheEviction) => {
      r.commands[1]!.stdout = "1\n";
    },
    (r: CacheEviction) => {
      r.commands[1]!.command[3] = "/tmp/drop_caches";
    },
  ]) {
    const receipt = structuredClone(accepted);
    mutate(receipt);
    assert.throws(() => assertCacheEviction(receipt));
  }
});
