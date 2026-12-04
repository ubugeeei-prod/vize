import assert from "node:assert/strict";
import fs, { existsSync, fstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import childProcess, { spawnSync } from "node:child_process";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { object, readJson, run, writeJson } from "./literal-style-io.ts";
const scripts = dirname(fileURLToPath(import.meta.url));
function custody(context: TestContext, beforeRemoval?: () => void): string {
  const parent = process.env.VIZE_UPSTREAM_FINAL_CONTROLS ?? tmpdir();
  mkdirSync(parent, { recursive: true });
  const root = mkdtempSync(join(parent, "io-control-"));
  context.after(() => {
    beforeRemoval?.();
    if (process.env.VIZE_UPSTREAM_FINAL_CONTROLS === undefined)
      rmSync(root, { recursive: true, force: true });
  });
  return root;
}
await test("every acquired output descriptor closes when a later open or receipt setup fails", (context) => {
  const root = custody(context);
  const originalOpen = fs.openSync;
  const opened: number[] = [];
  const tracked = context.mock.method(fs, "openSync", (...args: Parameters<typeof fs.openSync>) => {
    const fd = originalOpen(...args);
    if (typeof args[0] === "string" && args[1] === "w" && /\.(stdout|stderr)\.bin$/.test(args[0]))
      opened.push(fd);
    return fd;
  });
  syncBuiltinESMExports();
  try {
    for (const [index, blocked] of ["stderr.bin", "started.json", "request.json"].entries()) {
      const folder = join(root, String(index));
      mkdirSync(folder);
      mkdirSync(join(folder, "setup." + blocked));
      opened.length = 0;
      assert.throws(() => run(process.execPath, ["--version"], folder, folder, "setup"));
      assert.equal(opened.length, index === 0 ? 1 : 2);
      for (const fd of opened) assert.throws(() => fstatSync(fd), { code: "EBADF" });
      assert.equal(existsSync(join(folder, "setup.child-started.json")), false);
    }
  } finally {
    tracked.mock.restore();
    syncBuiltinESMExports();
  }
});
await test("a missing working directory retains an actual launch error without claiming a timeout", (context) => {
  const root = custody(context);
  assert.throws(() => run(process.execPath, ["--version"], join(root, "missing"), root, "launch"));
  const status = object(readJson(join(root, "launch.status.json")), "actual launch refusal");
  assert.equal(status.timedOut, false);
  assert.equal(status.childOutcomeKnown, false);
  assert.equal(status.rawComplete, false);
  assert.equal(status.hashesProvisional, true);
  assert(typeof status.ownerError === "string" && status.ownerError.includes("ENOENT"));
  assert.equal(existsSync(join(root, "launch.child-status.json")), false);
});
await test("known-group cleanup survives failed owner-status retention and leaves provisional snapshots", async (context) => {
  const originalKill = process.kill.bind(process);
  let writerStopped = false;
  const root = custody(context, () => {
    const file = join(root, "fixture.pid");
    if (writerStopped || !existsSync(file)) return;
    const pid = Number(readFileSync(file, "utf8"));
    if (Number.isSafeInteger(pid) && pid > 1) {
      try {
        originalKill(-pid, "SIGKILL");
      } catch (error: unknown) {
        if (!(error instanceof Error) || !("code" in error) || error.code !== "ESRCH") throw error;
      }
    }
  });
  const pidPath = join(root, "fixture.pid");
  const startedPath = join(root, "broken-retention.child-started.json");
  const originalWrite = fs.writeFileSync;
  const killed: number[] = [];
  const write = context.mock.method(
    fs,
    "writeFileSync",
    (...args: Parameters<typeof fs.writeFileSync>) => {
      if (args[0] === join(root, "broken-retention.status.json"))
        throw new Error("injected status retention failure");
      originalWrite(...args);
    },
  );
  const kill = context.mock.method(process, "kill", (...args: Parameters<typeof process.kill>) => {
    if (args[1] === "SIGKILL") killed.push(args[0]);
    return originalKill(...args);
  });
  syncBuiltinESMExports();

  try {
    assert.throws(() =>
      run(
        process.execPath,
        [
          join(scripts, "literal-style-owner-failure-fixture.ts"),
          "signal-owner",
          pidPath,
          startedPath,
        ],
        root,
        root,
        "broken-retention",
        process.env,
        { childTimeoutMs: 4000, absoluteDeadlineMs: Date.now() + 5000 },
      ),
    );
  } finally {
    write.mock.restore();
    kill.mock.restore();
    syncBuiltinESMExports();
  }
  const pid = Number(readFileSync(pidPath, "utf8"));
  assert(Number.isSafeInteger(pid) && pid > 1);
  assert(killed.includes(-pid), "the selected group was signalled despite the status-write error");
  assert.equal(existsSync(join(root, "broken-retention.child-status.json")), false);
  const until = Date.now() + 1000;
  for (;;) {
    const state = spawnSync("ps", ["-o", "stat=", "-p", String(pid)], { timeout: 1000 });
    assert.equal(state.error, undefined);
    assert(state.status === 0 || state.status === 1);
    const text = state.stdout.toString().trim();
    if (text === "" || text.startsWith("Z")) {
      writerStopped = true;
      break;
    }
    assert(Date.now() < until, "known writer still executes after fallback cleanup");
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
  }
  writeJson(join(root, "injected-retention-refusal.json"), {
    expectedStatusWriteFailure: true,
    killedGroup: -pid,
    childTerminalInvented: false,
    positiveContinuation: false,
  });
});

await test("stale child receipts never launch signal or truncate a new same-name attempt", (context) => {
  const root = custody(context);
  let launched = false,
    killed = false;
  const spawn = context.mock.method(childProcess, "spawnSync", () => {
    launched = true;
    throw new Error("unexpected launch");
  });
  const kill = context.mock.method(process, "kill", (): true => {
    killed = true;
    return true;
  });
  syncBuiltinESMExports();
  try {
    for (const [index, kind] of ["started", "terminal", "direct", "dangling"].entries()) {
      const folder = join(root, String(index));
      mkdirSync(folder);
      const stale = join(
        folder,
        kind === "terminal"
          ? "same.child-status.json"
          : kind === "direct"
            ? "same.child-status.json.direct.json"
            : "same.child-started.json",
      );
      const witness = Buffer.from(JSON.stringify({ pid: process.pid }));
      if (kind === "dangling") fs.symlinkSync(join(folder, "missing"), stale);
      else fs.writeFileSync(stale, witness);
      fs.writeFileSync(join(folder, "same.stdout.bin"), "prior stdout");
      fs.writeFileSync(join(folder, "same.stderr.bin"), "prior stderr");
      assert.throws(
        () => run(process.execPath, ["--version"], folder, folder, "same"),
        /Fresh child receipts required/,
      );
      assert.equal(launched, false);
      assert.equal(killed, false);
      assert.equal(readFileSync(join(folder, "same.stdout.bin"), "utf8"), "prior stdout");
      assert.equal(readFileSync(join(folder, "same.stderr.bin"), "utf8"), "prior stderr");
      if (kind === "dangling") assert.equal(fs.readlinkSync(stale), join(folder, "missing"));
      else assert.deepEqual(readFileSync(stale), witness);
      assert.equal(existsSync(join(folder, "same.request.json")), false);
    }
  } finally {
    spawn.mock.restore();
    kill.mock.restore();
    syncBuiltinESMExports();
  }
});
