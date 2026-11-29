/** Runner integration only: no project benchmark and no timing threshold. */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { processResultArgs } from "./support/program-path.ts";
import { runLinuxInvocation } from "../../tools/benchmarks/scripts/typecheck-owned-pair-run.ts";
import { assertCacheEviction } from "../../tools/benchmarks/scripts/typecheck-owned-os-cache.ts";

const enabled = process.platform === "linux" && process.env.GITHUB_ACTIONS === "true";
test(
  "Linux runner closes raw files, GNU time, fresh cache and separate live tree memory",
  { skip: !enabled },
  async () => {
    const out = mkdtempSync(join(tmpdir(), "owned-pair-linux-test-"));
    try {
      const run = await runLinuxInvocation({
        command: [process.execPath, ...processResultArgs({ stdout: [0, 255, 10], delayMs: 400 })],
        cwd: out,
        out: join(out, "sample"),
        native: null,
        memory: true,
        dropOsCaches: true,
        timeoutMs: 10_000,
      });
      assert.equal(run.raw.status, 0);
      assertCacheEviction(run.receipt.osCacheEviction!);
      assert.deepEqual(
        JSON.parse(readFileSync(join(out, "sample/os-cache-eviction.json"), "utf8")),
        run.receipt.osCacheEviction,
      );
      assert.deepEqual(run.raw.stdout, Buffer.from([0, 255, 10]));
      assert.deepEqual(readFileSync(join(out, "sample/stdout.raw")), run.raw.stdout);
      assert.equal(run.raw.stderr.length, 0);
      assert.ok(run.receipt.treeCpuMs != null);
      assert.ok(run.receipt.gnuTime.maxSingleProcessRssKb > 0);
      const tree = JSON.parse(readFileSync(join(out, "sample/tree-memory.json"), "utf8"));
      assert.equal(run.receipt.memoryQualified, true, JSON.stringify(tree));
      assert.ok(tree.samples.some((sample: { processes: number }) => sample.processes > 0));
      assert.ok(tree.executablePaths.length > 0);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  },
);

test(
  "Linux runner retains failed command stdout/stderr and status without retry",
  { skip: !enabled },
  async () => {
    const out = mkdtempSync(join(tmpdir(), "owned-pair-linux-failure-"));
    try {
      const run = await runLinuxInvocation({
        command: [
          process.execPath,
          ...processResultArgs({ stdout: "partial", stderr: "exact failure\n", status: 7 }),
        ],
        cwd: out,
        out: join(out, "sample"),
        native: null,
        memory: false,
        timeoutMs: 10_000,
      });
      assert.equal(run.raw.status, 7);
      assert.equal(run.raw.stdout.toString(), "partial");
      assert.equal(run.raw.stderr.toString(), "exact failure\n");
      assert.equal(JSON.parse(readFileSync(join(out, "sample/run.json"), "utf8")).status, 7);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  },
);
