import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { validateSupervision } from "./budget.ts";
import { json, record, sha } from "./evidence.ts";
import { childEnvironment } from "./runner.ts";
const here = dirname(fileURLToPath(import.meta.url));
const output = process.env.NATIVE_SCRIPT_BUDGET_CONTROLS_DIRECTORY;
if (process.platform !== "linux" || output === undefined)
  throw new Error("actual Ubuntu GNU timeout controls require a fresh evidence directory");
mkdirSync(output);
function writeJson(path: string, value: unknown): void {
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
}
function supervise(mode: string): {
  directory: string;
  supervisor: Record<string, unknown>;
  status: Record<string, unknown>;
  stdout: Buffer;
} {
  if (output === undefined) throw new Error("missing control output");
  const directory = join(output, mode);
  mkdirSync(directory);
  const sharedDeadline = Number(process.env.NATIVE_SCRIPT_WORK_DEADLINE_EPOCH_SECONDS) * 1000;
  if (!Number.isSafeInteger(sharedDeadline) || sharedDeadline <= 0)
    throw new Error("shared first-step work deadline required for real controls");
  const deadline = Math.min(Date.now() + 13_000, sharedDeadline);
  const argv = [
    join(here, "budget.ts"),
    directory,
    String(deadline),
    process.execPath,
    join(here, "budget-fixture.ts"),
    mode,
  ];
  writeJson(join(directory, "invocation.json"), {
    executable: process.execPath,
    argv,
    startedAtMilliseconds: Date.now(),
    deadline,
    parentPid: process.pid,
  });
  const out = openSync(join(directory, "stdout.raw"), "wx"),
    err = openSync(join(directory, "stderr.raw"), "wx");
  let status: { exitCode: number | null; signal: string | null; spawnError: string | null };
  try {
    const child = spawnSync(process.execPath, argv, {
      env: childEnvironment(process.env),
      stdio: ["ignore", out, err],
    });
    status = {
      exitCode: child.status,
      signal: child.signal,
      spawnError: child.error?.message ?? null,
    };
  } finally {
    closeSync(out);
    closeSync(err);
  }
  writeJson(join(directory, "status.json"), { ...status, finishedAtMilliseconds: Date.now() });
  const stdout = readFileSync(join(directory, "stdout.raw")),
    stderr = readFileSync(join(directory, "stderr.raw"));
  writeJson(join(directory, "streams.json"), {
    stdoutBytes: stdout.length,
    stdoutSha256: sha(stdout),
    stderrBytes: stderr.length,
    stderrSha256: sha(stderr),
  });
  return {
    directory,
    supervisor: record(
      json(readFileSync(join(directory, "supervisor-status.json"))),
      "actual supervisor status",
    ),
    status,
    stdout,
  };
}
test("a completed payload has a drained own process group before raw hashes are admitted", () => {
  const result = supervise("normal");
  assert.equal(result.status.exitCode, 0);
  validateSupervision(result.supervisor);
  assert.equal(result.stdout.toString("utf8"), "payload-complete\n");
});
test("an exit-zero parent with a live delayed-writing grandchild is incomplete and fails", async () => {
  const result = supervise("zero-with-descendant");
  assert.equal(result.supervisor.exitCode, 0);
  assert.notEqual(result.status.exitCode, 0);
  assert.throws(() => validateSupervision(result.supervisor));
  assert.equal(
    record(result.supervisor.groupFinalization, "group finalization").forcedCleanup,
    true,
  );
  await new Promise<void>((resolve) => setTimeout(resolve, 700));
  assert.equal(sha(readFileSync(join(result.directory, "stdout.raw"))), sha(result.stdout));
  assert.equal(result.stdout.includes(Buffer.from("delayed-descendant-write")), false);
});
test("a timeout with a live grandchild retains actual124 and cannot receive positive credit", async () => {
  const result = supervise("timeout-with-descendant");
  assert.equal(result.supervisor.exitCode, 124);
  assert.notEqual(result.status.exitCode, 0);
  assert.throws(() => validateSupervision(result.supervisor));
  assert.equal(
    record(result.supervisor.groupFinalization, "group finalization").forcedCleanup,
    true,
  );
  await new Promise<void>((resolve) => setTimeout(resolve, 700));
  assert.equal(sha(readFileSync(join(result.directory, "stdout.raw"))), sha(result.stdout));
});
