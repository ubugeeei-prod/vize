import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { observeGroupDrain } from "./literal-style-process-owner.ts";
import { assertExpectedOwner } from "./literal-style-owner-failure-fixture.ts";
import { fileURLToPath, pathToFileURL } from "node:url";
import { decode, keys, object, readJson, run, sha, writeJson } from "./literal-style-io.ts";

const folder = dirname(fileURLToPath(import.meta.url));
const root =
  process.env.VIZE_UPSTREAM_OWNER_CONTROLS ?? mkdtempSync(join(tmpdir(), "vize-owner-controls-"));
mkdirSync(root, { recursive: true });
if (process.env.VIZE_UPSTREAM_OWNER_CONTROLS === undefined)
  after(() => rmSync(root, { recursive: true, force: true }));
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
    [
      "status",
      "signal",
      "spawnError",
      "timedOut",
      "groupDrained",
      "forcedCleanup",
      "groupError",
      "directStatusError",
    ],
    "actual refused child status",
  );
  assert.equal(terminal.status, null);
  assert.equal(terminal.signal, "SIGKILL");
  assert.equal(terminal.groupDrained, true);
  assert.equal(terminal.forcedCleanup, true);
  assert.equal(terminal.directStatusError, null);
  assert.equal(typeof terminal.spawnError, "string");
  assert.notEqual(terminal.spawnError, "");
});
await test("an externally signalled owner triggers known-group cleanup without inventing a child terminal status", async () => {
  const custody = mkdtempSync(join(root, "signal-failure-"));
  const pidPath = join(custody, "fixture.pid");
  const startedPath = join(custody, "signalled-owner.child-started.json");
  assert.throws(() =>
    run(
      process.execPath,
      [
        join(folder, "literal-style-owner-failure-fixture.ts"),
        "signal-owner",
        pidPath,
        startedPath,
      ],
      custody,
      custody,
      "signalled-owner",
      process.env,
      { absoluteDeadlineMs: Date.now() + 5000, childTimeoutMs: 4000 },
    ),
  );
  assert.equal(existsSync(join(custody, "signalled-owner.child-status.json")), false);
  const owner = object(readJson(join(custody, "signalled-owner.status.json")), "raw owner status");
  assert.equal(owner.rawComplete, false);
  assert.equal(owner.hashesProvisional, true);
  assert.equal(owner.childOutcomeKnown, false);
  assert.equal(object(owner.recovery, "unknown selected-group recovery").groupDrained, null);
  assert.equal(owner.ownerSignal, "SIGKILL");
  assert.equal(owner.ownerStatus, null);
  const pid = readFileSync(pidPath, "utf8");
  assert(/^[1-9][0-9]+$/.test(pid));
  assert.deepEqual(keys(readJson(startedPath), ["pid"], "actual known recovery PID"), {
    pid: Number(pid),
  });
  const deadline = Date.now() + 1000;
  for (let attempt = 0; ; attempt += 1) {
    const observed = spawnSync("ps", ["-o", "stat=", "-p", pid], { timeout: 1000 });
    const prefix = join(custody, "independent-writer-" + attempt);
    writeJson(prefix + ".terminal.json", {
      status: observed.status,
      signal: observed.signal,
      error: observed.error?.message ?? null,
    });
    assert(Buffer.isBuffer(observed.stdout) && Buffer.isBuffer(observed.stderr));
    writeFileSync(prefix + ".stdout.bin", observed.stdout);
    writeFileSync(prefix + ".stderr.bin", observed.stderr);
    writeJson(prefix + ".status.json", {
      status: observed.status,
      signal: observed.signal,
      error: observed.error?.message ?? null,
      stdoutSha256: sha(observed.stdout),
      stderrSha256: sha(observed.stderr),
    });
    assert.equal(observed.error, undefined);
    assert(observed.status === 0 || observed.status === 1);
    const state = decode(observed.stdout).trim();
    if (state === "" || state.startsWith("Z")) break;
    assert(Date.now() < deadline, "selected child still executes after owner failure");
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
  }
});

await test("fixture signals only an explicitly matching original parent PID", () => {
  assert.equal(assertExpectedOwner(String(process.ppid)), process.ppid);
  for (const value of [undefined, "0", "1", "NaN", String(process.ppid + 1)])
    assert.throws(() => assertExpectedOwner(value), /Expected original owner PID/);
});
await test("group absence observed after its deadline is a timeout while on-time absence stays eligible", async (context) => {
  let now = 100;
  context.mock.method(Date, "now", () => now);
  context.mock.method(process, "kill", () => {
    const error = new Error("group absent");
    Object.assign(error, { code: "ESRCH" });
    now = 201;
    throw error;
  });
  const late = await observeGroupDrain(23456, 200);
  assert.equal(late.groupDrained, true);
  assert.equal(late.forcedCleanup, false);
  assert.equal(late.timedOut, true);
  now = 100;
  const onTime = await observeGroupDrain(23456, 300);
  assert.equal(onTime.groupDrained, true);
  assert.equal(onTime.forcedCleanup, false);
  assert.equal(onTime.timedOut, false);
});

await test("actual direct exit survives owner death before drain without inventing a group terminal", (context) => {
  const custody = mkdtempSync(join(root, "direct-exit-failure-"));
  const pidPath = join(custody, "writer.pid");
  const marker = join(custody, "cleanup-before-direct.json");
  const label = "direct-exit-owner";
  const fixture = join(folder, "literal-style-owner-failure-fixture.ts");
  const closeFault = join(folder, "literal-style-owner-close-fault.fixture.ts");
  context.after(() => {
    if (existsSync(join(custody, label + ".child-started.json"))) {
      const known = object(
        readJson(join(custody, label + ".child-started.json")),
        "owned cleanup PID",
      );
      assert(typeof known.pid === "number" && Number.isSafeInteger(known.pid) && known.pid > 1);
      try {
        process.kill(-known.pid, "SIGKILL");
      } catch (error: unknown) {
        if (!(error instanceof Error) || !("code" in error) || error.code !== "ESRCH") throw error;
      }
    }
  });
  assert.throws(() =>
    run(
      process.execPath,
      [fixture, "exit-with-writer", pidPath],
      custody,
      custody,
      label,
      {
        ...process.env,
        NODE_OPTIONS: (
          (process.env.NODE_OPTIONS ?? "") +
          " --import=" +
          pathToFileURL(closeFault).href
        ).trim(),
        VIZE_LITERAL_TEST_CLOSE_FAULT: "1",
        VIZE_LITERAL_TEST_DRAIN_MARKER: marker,
      },
      { childTimeoutMs: 4000, absoluteDeadlineMs: Date.now() + 5000 },
    ),
  );
  const statusPath = join(custody, label + ".child-status.json");
  const direct = keys(
    readJson(statusPath + ".direct.json"),
    ["pid", "status", "signal", "spawnError", "timedOut"],
    "retained original close",
  );
  assert.equal(direct.status, 7);
  assert.equal(direct.signal, null);
  assert.equal(direct.spawnError, null);
  assert.equal(direct.timedOut, false);
  const started = keys(
    readJson(join(custody, label + ".child-started.json")),
    ["pid"],
    "actual direct child PID",
  );
  assert.equal(direct.pid, started.pid);
  assert.equal(existsSync(statusPath), false);
  assert.equal(existsSync(marker), false, "direct status was retained before any drain cleanup");
  const state = object(readJson(join(custody, label + ".status.json")), "refused owner outcome");
  assert.equal(state.ownerSignal, "SIGKILL");
  assert.equal(state.childOutcomeKnown, false);
  assert.equal(state.rawComplete, false);
  assert.equal(state.hashesProvisional, true);
  assert.deepEqual(state.directChildOutcome, direct);
  assert.equal(object(state.recovery, "unknown selected-group drain").groupDrained, null);
});

await test("failed direct-status retention still drains a successful payload and refuses continuation", () => {
  const custody = mkdtempSync(join(root, "direct-retention-failure-"));
  const closeFault = join(folder, "literal-style-owner-close-fault.fixture.ts");
  const label = "unretained-direct";
  assert.throws(() =>
    run(
      process.execPath,
      ["--version"],
      custody,
      custody,
      label,
      {
        ...process.env,
        NODE_OPTIONS: (
          (process.env.NODE_OPTIONS ?? "") +
          " --import=" +
          pathToFileURL(closeFault).href
        ).trim(),
        VIZE_LITERAL_TEST_CLOSE_FAULT: "write-failure",
        VIZE_LITERAL_TEST_DRAIN_MARKER: join(custody, "unexpected-cleanup.json"),
      },
      { childTimeoutMs: 4000, absoluteDeadlineMs: Date.now() + 5000 },
    ),
  );
  const terminal = object(
    readJson(join(custody, label + ".child-status.json")),
    "actual child and retained drain",
  );
  assert.equal(terminal.status, 0);
  assert.equal(terminal.signal, null);
  assert.equal(terminal.groupDrained, true);
  assert.equal(terminal.forcedCleanup, false);
  assert.equal(terminal.directStatusError, "injected direct-status write failure");
  assert.equal(existsSync(join(custody, label + ".child-status.json.direct.json")), false);
  const state = object(readJson(join(custody, label + ".status.json")), "refused retention result");
  assert.equal(state.ownerStatus, 1);
  assert.equal(state.status, 0);
  assert.equal(state.childOutcomeKnown, true);
  assert.equal(state.directChildOutcome, null);
  assert.equal(state.rawComplete, false);
  assert.equal(state.hashesProvisional, true);
});
