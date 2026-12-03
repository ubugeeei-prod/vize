import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { validateSupervision } from "./budget.ts";
import { json, record, sha, string } from "./evidence.ts";
import { childEnvironment } from "./runner.ts";
test("the whole Node deadline also stops synchronous work after its last payload", () => {
  assert.equal(process.platform, "linux");
  const here = dirname(fileURLToPath(import.meta.url));
  const directory = string(
    process.env.FORMATTER_CONTROLLER_CONTROL_DIRECTORY,
    "fresh control evidence directory",
  );
  mkdirSync(directory);
  const deadline = Math.min(
    Date.now() + 13_000,
    Number(process.env.NATIVE_SCRIPT_WORK_DEADLINE_EPOCH_SECONDS) * 1000,
  );
  const args = [
    join(here, "budget.ts"),
    directory,
    String(deadline),
    process.execPath,
    join(here, "controller-fixture.ts"),
  ];
  writeFileSync(
    join(directory, "invocation.json"),
    JSON.stringify({ executable: process.execPath, args, deadline }) + "\n",
    { flag: "wx" },
  );
  const out = openSync(join(directory, "stdout.raw"), "wx"),
    err = openSync(join(directory, "stderr.raw"), "wx");
  let child: ReturnType<typeof spawnSync>;
  try {
    child = spawnSync(process.execPath, args, {
      env: childEnvironment(process.env),
      stdio: ["ignore", out, err],
    });
  } finally {
    closeSync(out);
    closeSync(err);
  }
  writeFileSync(
    join(directory, "status.json"),
    JSON.stringify({
      exitCode: child.status,
      signal: child.signal,
      error: child.error?.message ?? null,
    }) + "\n",
    { flag: "wx" },
  );
  const stdout = readFileSync(join(directory, "stdout.raw")),
    stderr = readFileSync(join(directory, "stderr.raw"));
  writeFileSync(
    join(directory, "streams.json"),
    JSON.stringify({
      stdoutSha256: sha(stdout),
      stdoutBytes: stdout.length,
      stderrSha256: sha(stderr),
      stderrBytes: stderr.length,
    }) + "\n",
    { flag: "wx" },
  );
  const supervisor = record(
    json(readFileSync(join(directory, "supervisor-status.json"))),
    "actual whole-controller supervisor",
  );
  assert.equal(child.status, 124);
  assert.equal(supervisor.exitCode, 124);
  assert.throws(() => validateSupervision(supervisor));
  assert.equal(stdout.toString("utf8"), "actual-last-payload\nlast-payload-completed\n");
  assert.equal(stdout.includes(Buffer.from("postprocessing-completed")), false);
});
