/** Physical POSIX/Node FD and group controls only; no Rust, CLI, cache or performance credit. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  captureCommand,
  requireTransport,
} from "../../.github/actions/qualify-normal-observer/command.ts";
import type { ObserverBudget } from "../../.github/actions/qualify-normal-observer/budget.ts";
import { killAndConfirmProcessGroup } from "../../.github/actions/qualify-normal-observer/owned-process-group.ts";
import { fatalUtf8, readJson, object } from "./protocol.ts";
function control(): { budget: ObserverBudget; env: NodeJS.ProcessEnv; cleanup: () => void } {
  const kept = process.env.NORMAL_OBSERVER_CONTROL_ROOT;
  if (kept) fs.mkdirSync(kept, { recursive: true });
  const directory = fs.mkdtempSync(path.join(kept ?? os.tmpdir(), "owned-normal-control-")),
    now = Date.now();
  const roots = {
    budget: path.join(directory, "budget"),
    build: path.join(directory, "build"),
    preflight: path.join(directory, "preflight"),
    policy: path.join(directory, "policy"),
    upload: path.join(directory, "upload"),
  };
  fs.mkdirSync(roots.build);
  return {
    budget: {
      schema: 1,
      startedAtMs: now,
      workDeadlineMs: now + 60000,
      captureDeadlineMs: now + 65000,
      archiveDeadlineMs: now + 70000,
      uploadDeadlineMs: now + 75000,
      run: "component-control",
      attempt: "1",
      profile: "ci-opt",
      actionRef: "component-control-only",
      actionRepository: "local-controlled-node-fixture",
      driverSha: "component-control-only",
      ownerFiles: {},
      node: {
        version: process.version,
        executable: process.execPath,
        sha256: "not-a-source-custody-claim",
      },
      roots,
    },
    env: Object.fromEntries(
      ["HOME", "PATH"]
        .filter((key) => process.env[key] !== undefined)
        .map((key) => [key, process.env[key]]),
    ),
    cleanup: () => {
      if (!kept) fs.rmSync(directory, { recursive: true, force: true });
    },
  };
}
test(
  "direct FD bytes and actual status survive before a fatal payload decode",
  { timeout: 10000 },
  async () => {
    const ctx = control();
    try {
      const result = await captureCommand({
        command: [process.execPath, "-e", "process.stdout.write(Buffer.from([0xc3,0x28]));"],
        cwd: ctx.budget.roots.build,
        env: ctx.env,
        rawDirectory: path.join(ctx.budget.roots.build, "invalid-utf8"),
        budget: ctx.budget,
        phase: "work",
        maximumPayloadMs: 3000,
      });
      requireTransport(result);
      assert.equal(result.direct.status, 0);
      assert.deepEqual(fs.readFileSync(result.stdoutFile), Buffer.from([0xc3, 0x28]));
      assert.equal(
        object(readJson(path.join(result.rawDirectory, "direct-status.json"))).status,
        0,
      );
      assert.throws(() => fatalUtf8(fs.readFileSync(result.stdoutFile)), TypeError);
      assert.equal(fs.readFileSync(result.stderrFile).length, 0);
    } finally {
      ctx.cleanup();
    }
  },
);
test(
  "owned transport preserves a real payload exit one without inventing payload success",
  { timeout: 10000 },
  async () => {
    const ctx = control();
    try {
      const result = await captureCommand({
        command: [
          process.execPath,
          "-e",
          "process.stdout.write('actual-error-packet');process.exitCode=1;",
        ],
        cwd: ctx.budget.roots.build,
        env: ctx.env,
        rawDirectory: path.join(ctx.budget.roots.build, "status-one"),
        budget: ctx.budget,
        phase: "work",
        maximumPayloadMs: 3000,
      });
      requireTransport(result);
      assert.equal(result.direct.status, 1);
      assert.equal(
        object(readJson(path.join(result.rawDirectory, "direct-status.json"))).status,
        1,
      );
      assert.equal(fs.readFileSync(result.stdoutFile, "utf8"), "actual-error-packet");
    } finally {
      ctx.cleanup();
    }
  },
);
test(
  "direct zero with a live owned grandchild is refused even after forced cleanup",
  { timeout: 10000 },
  async () => {
    const ctx = control();
    let pid: number | null = null;
    try {
      const script =
        "const {spawn}=require('node:child_process');const child=spawn(process.execPath,['-e','setTimeout(()=>{},60000)'],{stdio:'ignore'});child.unref();process.stdout.write('direct-zero');";
      const result = await captureCommand({
        command: [process.execPath, "-e", script],
        cwd: ctx.budget.roots.build,
        env: ctx.env,
        rawDirectory: path.join(ctx.budget.roots.build, "live-grandchild"),
        budget: ctx.budget,
        phase: "work",
        maximumPayloadMs: 3000,
      });
      pid = result.group?.pid ?? null;
      assert.equal(result.direct?.status, 0);
      assert.equal(result.group?.residualAtClose, true);
      assert.equal(result.group?.finalization.killAttempted, true);
      assert.throws(() => requireTransport(result));
      assert.equal(
        object(readJson(path.join(result.rawDirectory, "direct-status.json"))).status,
        0,
      );
      assert.equal(fs.readFileSync(result.stdoutFile, "utf8"), "direct-zero");
    } finally {
      if (pid !== null) killAndConfirmProcessGroup(pid, 2000);
      ctx.cleanup();
    }
  },
);
test(
  "bounded payload timeout retains partial raw stdout and a refused actual terminal",
  { timeout: 10000 },
  async () => {
    const ctx = control();
    let pid: number | null = null;
    try {
      const result = await captureCommand({
        command: [
          process.execPath,
          "-e",
          "process.stdout.write('before-timeout');setTimeout(()=>{},60000);",
        ],
        cwd: ctx.budget.roots.build,
        env: ctx.env,
        rawDirectory: path.join(ctx.budget.roots.build, "timeout"),
        budget: ctx.budget,
        phase: "work",
        maximumPayloadMs: 3000,
      });
      pid = result.group?.pid ?? null;
      assert.equal(result.group?.executionTimeoutMs, 3000);
      assert.match(result.group?.error ?? "", /ETIMEDOUT/u);
      assert.throws(() => requireTransport(result));
      assert.equal(fs.readFileSync(result.stdoutFile, "utf8"), "before-timeout");
      const direct = object(readJson(path.join(result.rawDirectory, "direct-status.json")));
      assert.equal(direct.status, null);
      assert.equal(direct.signal, "SIGKILL");
    } finally {
      if (pid !== null) killAndConfirmProcessGroup(pid, 2000);
      ctx.cleanup();
    }
  },
);
