/** The outer single-group route cannot bless successful orphan/timeout transport. */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { captureProcessWithFiles } from "../../../../../.qualification/retained-process-capture.ts";

function capture(script: string, directory: string) {
  const command = [process.execPath, "-e", script];
  return captureProcessWithFiles({
    command,
    supervisor: command,
    cwd: directory,
    env: { PATH: process.env.PATH, HOME: process.env.HOME },
    rawDir: join(directory, "raw"),
    stdoutFile: join(directory, "stdout.bin"),
    stderrFile: join(directory, "stderr.bin"),
    observerTimeoutMs: 3000,
    phase: "source-only-guardian-control",
    payloadKind: "preflight-wrapper",
  });
}
test("one outer guardian admits an ordinary non-detached child tree", () => {
  const previous = process.env.CANON_KEY_WORK_DEADLINE_MS;
  const directory = mkdtempSync(join(tmpdir(), "jsx-replay-guardian-"));
  process.env.CANON_KEY_WORK_DEADLINE_MS = String(Date.now() + 30_000);
  try {
    const result = capture("process.stdout.write('actual raw')", directory);
    assert.equal(result.status, 0);
    assert.equal(result.stdout.toString(), "actual raw");
    const group = JSON.parse(readFileSync(result.guardianResultPath, "utf8"));
    assert.equal(group.finalization.residualAtClose, false);
    assert.equal(group.finalization.confirmed, true);
  } finally {
    if (previous === undefined) delete process.env.CANON_KEY_WORK_DEADLINE_MS;
    else process.env.CANON_KEY_WORK_DEADLINE_MS = previous;
    rmSync(directory, { recursive: true });
  }
});
test("exit-zero controller with an unref orphan in its same owned group is refused after cleanup", () => {
  const previous = process.env.CANON_KEY_WORK_DEADLINE_MS;
  const directory = mkdtempSync(join(tmpdir(), "jsx-replay-orphan-"));
  process.env.CANON_KEY_WORK_DEADLINE_MS = String(Date.now() + 30_000);
  try {
    assert.throws(
      () =>
        capture(
          "require('node:child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{detached:false,stdio:'ignore'}).unref()",
          directory,
        ),
      /guardian launcher did not exit cleanly/u,
    );
    const group = JSON.parse(
      readFileSync(join(directory, "raw/guardian-group-result.json"), "utf8"),
    );
    assert.equal(group.status, 0);
    assert.equal(group.finalization.residualAtClose, true);
    assert.equal(group.finalization.confirmed, true);
  } finally {
    if (previous === undefined) delete process.env.CANON_KEY_WORK_DEADLINE_MS;
    else process.env.CANON_KEY_WORK_DEADLINE_MS = previous;
    rmSync(directory, { recursive: true });
  }
});

test("independent guardian terminates a controller whose own event loop is blocked", () => {
  const previous = process.env.CANON_KEY_WORK_DEADLINE_MS;
  const directory = mkdtempSync(join(tmpdir(), "jsx-replay-blocked-"));
  process.env.CANON_KEY_WORK_DEADLINE_MS = String(Date.now() + 30_000);
  try {
    assert.throws(
      () => capture("while(true){}", directory),
      /guardian launcher did not exit cleanly/u,
    );
    const group = JSON.parse(
      readFileSync(join(directory, "raw/guardian-group-result.json"), "utf8"),
    );
    assert.equal(group.status, null);
    assert.ok(group.signal === "SIGTERM" || group.signal === "SIGKILL");
    assert.equal(group.finalization.confirmed, true);
    assert.equal(group.directClosed, true);
  } finally {
    if (previous === undefined) delete process.env.CANON_KEY_WORK_DEADLINE_MS;
    else process.env.CANON_KEY_WORK_DEADLINE_MS = previous;
    rmSync(directory, { recursive: true });
  }
});
