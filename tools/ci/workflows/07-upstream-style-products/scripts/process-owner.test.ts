import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { keys, object, readJson, run, sha, writeJson } from "./literal-style-io.ts";

const folder = dirname(fileURLToPath(import.meta.url));
const root =
  process.env.VIZE_UPSTREAM_OWNER_CONTROLS ?? mkdtempSync(join(tmpdir(), "vize-owner-controls-"));
mkdirSync(root, { recursive: true });
await test("failure to retain a spawned child's receipt kills it and retains a refused terminal result", () => {
  const custody = mkdtempSync(join(root, "receipt-failure-"));
  const started = join(custody, "blocked-started.json");
  mkdirSync(started);
  const statusPath = join(custody, "child-status.json");
  const requestPath = join(custody, "request.json");
  writeJson(requestPath, {
    command: process.execPath,
    args: [join(folder, "literal-style-owner-failure-fixture.ts"), "loop"],
    cwd: custody,
    deadline: Date.now() + 5000,
    childStatusPath: statusPath,
    childStartedPath: started,
  });
  const outPath = join(custody, "stdout.bin");
  const errPath = join(custody, "stderr.bin");
  const out = openSync(outPath, "w");
  const err = openSync(errPath, "w");
  let result: ReturnType<typeof spawnSync>;
  try {
    result = spawnSync(
      process.execPath,
      [join(folder, "literal-style-process-owner.ts"), requestPath],
      {
        stdio: ["ignore", out, err],
        timeout: 7000,
      },
    );
  } finally {
    closeSync(out);
    closeSync(err);
  }
  writeJson(join(custody, "owner-status.json"), {
    status: result.status,
    signal: result.signal,
    error: result.error?.message ?? null,
    stdoutSha256: sha(readFileSync(outPath)),
    stderrSha256: sha(readFileSync(errPath)),
  });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 1);
  const terminal = keys(
    readJson(statusPath),
    ["status", "signal", "spawnError", "timedOut", "groupDrained", "forcedCleanup", "groupError"],
    "actual refused child status",
  );
  assert.equal(terminal.status, null);
  assert.equal(terminal.signal, "SIGKILL");
  assert.equal(terminal.groupDrained, true);
  assert.equal(terminal.forcedCleanup, true);
  assert.equal(typeof terminal.spawnError, "string");
  assert.notEqual(terminal.spawnError, "");
});
await test("an externally signalled owner triggers known-group cleanup without inventing a child terminal status", () => {
  const custody = mkdtempSync(join(root, "signal-failure-"));
  const pidPath = join(custody, "fixture.pid");
  assert.throws(() =>
    run(
      process.execPath,
      [join(folder, "literal-style-owner-failure-fixture.ts"), "signal-owner", pidPath],
      custody,
      custody,
      "signalled-owner",
      process.env,
      { absoluteDeadlineMs: Date.now() + 5000, childTimeoutMs: 4000 },
    ),
  );
  const owner = object(readJson(join(custody, "signalled-owner.status.json")), "raw owner status");
  assert.equal(owner.ownerSignal, "SIGKILL");
  assert.equal(owner.ownerStatus, null);
  const pid = readFileSync(pidPath, "utf8");
  assert(/^[1-9][0-9]+$/.test(pid));
  const observed = spawnSync("ps", ["-o", "stat=", "-p", pid], { encoding: "utf8", timeout: 1000 });
  writeJson(join(custody, "independent-writer-status.json"), {
    status: observed.status,
    signal: observed.signal,
    error: observed.error?.message ?? null,
    stdout: observed.stdout,
    stderr: observed.stderr,
  });
  assert.equal(observed.error, undefined);
  assert(observed.status === 0 || observed.status === 1);
  assert(
    observed.stdout.trim() === "" || observed.stdout.trim().startsWith("Z"),
    "selected child still executes after owner failure",
  );
});
