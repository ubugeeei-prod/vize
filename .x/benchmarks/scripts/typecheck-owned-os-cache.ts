/** Optional Linux page/dentry/inode eviction, outside every measured interval. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { writeJson } from "./typecheck-owned-pair-evidence.ts";

type Command = {
  command: string[];
  status: number | null;
  signal: string | null;
  error: string | null;
  stdout: string;
  stderr: string;
};
export type CacheEviction = {
  method: "Linux sync then drop_caches=3";
  outsideMeasuredInterval: true;
  commands: Command[];
};

export function requestedOsCacheEviction(env = process.env): boolean {
  const flag = env.VIZE_PAIR_DROP_OS_CACHES;
  assert.ok(flag === undefined || flag === "0" || flag === "1", "invalid OS cache policy");
  return flag === "1";
}

export function assertCacheEviction(receipt: CacheEviction): void {
  assert.equal(receipt.method, "Linux sync then drop_caches=3");
  assert.equal(receipt.outsideMeasuredInterval, true);
  assert.deepEqual(
    receipt.commands.map((row) => row.command),
    [["/usr/bin/sync"], ["/usr/bin/sudo", "-n", "/usr/bin/tee", "/proc/sys/vm/drop_caches"]],
  );
  for (const row of receipt.commands) {
    assert.equal(row.status, 0, JSON.stringify(row));
    assert.equal(row.signal, null);
    assert.equal(row.error, null);
    assert.equal(row.stderr, "");
  }
  assert.equal(receipt.commands[0]!.stdout, "");
  assert.equal(receipt.commands[1]!.stdout, "3\n");
}

function execute(command: string[], input?: string): Command {
  const result = spawnSync(command[0]!, command.slice(1), {
    encoding: "utf8",
    input,
    timeout: 60_000,
  });
  return {
    command,
    status: result.status,
    signal: result.signal,
    error: result.error?.message ?? null,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

export function evictLinuxOsCaches(out: string): CacheEviction {
  assert.equal(process.platform, "linux");
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  const commands = [execute(["/usr/bin/sync"])];
  if (commands[0]!.status === 0 && commands[0]!.error === null)
    commands.push(
      execute(["/usr/bin/sudo", "-n", "/usr/bin/tee", "/proc/sys/vm/drop_caches"], "3\n"),
    );
  const receipt: CacheEviction = {
    method: "Linux sync then drop_caches=3",
    outsideMeasuredInterval: true,
    commands,
  };
  // Preserve the failure too; an unsuccessful eviction must never become a sample.
  writeJson(join(out, "os-cache-eviction.json"), receipt);
  assertCacheEviction(receipt);
  return receipt;
}
