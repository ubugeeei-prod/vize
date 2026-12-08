/** Runner integration only: no project benchmark and no timing threshold. */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { processResultArgs } from "./support/program-path.ts";
import { runLinuxInvocation } from "../../tools/benchmarks/scripts/typecheck-owned-pair-run.ts";
import { assertCacheEviction } from "../../tools/benchmarks/scripts/typecheck-owned-os-cache.ts";
import {
  procStatHasAddressSpace,
  readTree,
} from "../../tools/benchmarks/scripts/lsp-vs-volar-metrics.ts";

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

test(
  "an exited Linux leader does not qualify memory still retained by its worker",
  { skip: !enabled },
  async () => {
    const out = mkdtempSync(join(tmpdir(), "owned-pair-worker-"));
    const binary = join(out, "worker");
    let child: ReturnType<typeof spawn> | undefined;
    let closed: Promise<{ status: number | null; signal: NodeJS.Signals | null }> | undefined;
    let deadline: NodeJS.Timeout | undefined;
    try {
      const compiled = spawnSync(
        "cc",
        [
          "-std=c11",
          "-O2",
          "-Wall",
          "-Wextra",
          "-Werror",
          "-pthread",
          join(import.meta.dirname, "support/process-tree-worker.c"),
          "-o",
          binary,
        ],
        { encoding: "utf8", timeout: 10_000 },
      );
      assert.equal(compiled.status, 0, compiled.stderr + compiled.stdout);
      child = spawn(binary, [], { stdio: ["pipe", "pipe", "pipe"] });
      const running = child;
      let stderr = "";
      running.stderr!.on("data", (chunk) => {
        stderr += chunk.toString();
      });
      closed = new Promise((resolve) => {
        running.once("close", (status, signal) => resolve({ status, signal }));
      });
      deadline = setTimeout(() => running.kill("SIGKILL"), 10_000);
      const ready = await new Promise<{ pid: number; tid: number; bytes: number }>(
        (resolve, reject) => {
          let stdout = "";
          running.stdout!.on("data", (chunk) => {
            stdout += chunk.toString();
            const newline = stdout.indexOf("\n");
            if (newline >= 0) {
              try {
                resolve(JSON.parse(stdout.slice(0, newline)));
              } catch (error) {
                reject(error);
              }
            }
          });
          running.once("error", reject);
          running.once("close", (status, signal) =>
            reject(new Error(`worker exited before readiness: ${status}/${signal}: ${stderr}`)),
          );
        },
      );
      assert.equal(ready.pid, running.pid);
      assert.notEqual(ready.tid, ready.pid);
      assert.equal(ready.bytes, 40 * 1024 * 1024);
      const leader = readFileSync(`/proc/${ready.pid}/stat`, "utf8");
      const fields = leader.slice(leader.lastIndexOf(")") + 2).split(" ");
      assert.equal(fields[0], "Z", leader);
      assert.ok(Number(fields[17]) > 1, leader);
      assert.equal(fields[20], "0", leader);
      const rollup = readFileSync(`/proc/${ready.tid}/smaps_rollup`, "utf8");
      const workerPss = /^Pss:\s+(\d+) kB/m.exec(rollup);
      assert.ok(workerPss != null, rollup);
      assert.ok(Number(workerPss[1]) * 1024 >= ready.bytes, rollup);
      assert.equal(procStatHasAddressSpace(leader), true);
      const tree = readTree([ready.pid], true, true);
      assert.deepEqual(tree.pids, [ready.pid]);
      assert.equal(tree.processes, 1);
      assert.equal(tree.pssBytes, null, JSON.stringify(tree));
      assert.equal(tree.pssExitedProcesses, 0);
      running.stdin!.end("release\n");
      assert.deepEqual(await closed, { status: 0, signal: null });
      assert.equal(stderr, "");
    } finally {
      if (deadline) clearTimeout(deadline);
      if (child && child.exitCode == null && child.signalCode == null) child.kill("SIGKILL");
      if (closed) await closed;
      rmSync(out, { recursive: true, force: true });
    }
  },
);
