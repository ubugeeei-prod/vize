/** Fixed job-window and external setup controller controls; no product compiler runs. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runPhaseCommand } from "../../tools/benchmarks/scripts/tsrx-observation/phase-driver.ts";
import {
  ARCHIVE_BUDGET_ENV,
  ARCHIVE_STEP_ENV,
  JOB_BUDGET_ENV,
  WORK_BUDGET_ENV,
  boundedPhaseMs,
  fixedJobBudget,
} from "../../tools/benchmarks/scripts/tsrx-observation/work-budget.ts";

for (const minutes of [35, 60] as const)
  test(`fixed ${minutes}-minute job reserves seven archive and three upload minutes`, () => {
    const anchor = 1_000_000,
      budget = fixedJobBudget(anchor, minutes);
    assert.deepEqual(budget, {
      anchorMs: anchor,
      workDeadlineMs: anchor + (minutes - 10) * 60_000,
      archiveDeadlineMs: anchor + (minutes - 3) * 60_000,
      jobDeadlineMs: anchor + minutes * 60_000,
    });
  });

function budgets(work: number, archive: number, job: number) {
  const keys = [WORK_BUDGET_ENV, ARCHIVE_BUDGET_ENV, JOB_BUDGET_ENV];
  const original = keys.map((key) => process.env[key]);
  for (const [index, value] of [work, archive, job].entries())
    process.env[keys[index]!] = String(value);
  return () => {
    for (const [index, key] of keys.entries()) {
      const value = original[index];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}
test("repeated work phases shrink against one fixed anchor and cannot borrow archive time", () => {
  const restore = budgets(100_000, 200_000, 300_000);
  try {
    assert.equal(boundedPhaseMs("work", 90_000, 5000, 20_000), 75_000);
    assert.equal(boundedPhaseMs("work", 90_000, 5000, 30_000), 65_000);
    assert.throws(() => boundedPhaseMs("work", 90_000, 5000, 95_000), /deadline/u);
    assert.equal(boundedPhaseMs("archive", 90_000, 5000, 100_000), 90_000);
    assert.throws(() => boundedPhaseMs("archive", 90_000, 5000, 195_000), /deadline/u);
  } finally {
    restore();
  }
});
test("archive refuses a missing or inverted upload reserve", () => {
  const restore = budgets(100_000, 200_000, 200_000);
  try {
    assert.throws(() => boundedPhaseMs("archive", 1000, 0, 150_000), /upload/u);
  } finally {
    restore();
  }
});
test("the archive child budget stops before its tighter outer step and cannot extend it", () => {
  const restore = budgets(100_000, 200_000, 300_000),
    original = process.env[ARCHIVE_STEP_ENV];
  try {
    process.env[ARCHIVE_STEP_ENV] = "150000";
    assert.equal(boundedPhaseMs("archive", 90_000, 5000, 100_000), 45_000);
    process.env[ARCHIVE_STEP_ENV] = "200001";
    assert.throws(() => boundedPhaseMs("archive", 90_000, 5000, 100_000), /only tighten/u);
  } finally {
    if (original === undefined) delete process.env[ARCHIVE_STEP_ENV];
    else process.env[ARCHIVE_STEP_ENV] = original;
    restore();
  }
});
test("setup status and arbitrary raw bytes survive before a nonzero phase is refused", async () => {
  const root = fs.mkdtempSync(join(tmpdir(), "tsrx-setup-phase-control-"));
  const now = Date.now(),
    restore = budgets(now + 30_000, now + 60_000, now + 240_000);
  const owner = join(root, "raw");
  try {
    await assert.rejects(
      runPhaseCommand({
        phase: "work",
        owner,
        cwd: root,
        maximumMs: 3000,
        command: [
          process.execPath,
          "-e",
          "process.stdout.write(Buffer.from([255]));process.stderr.write(Buffer.from([254]));process.exitCode=7",
        ],
      }),
    );
    assert.deepEqual(fs.readFileSync(join(owner, "stdout.bin")), Buffer.from([255]));
    assert.deepEqual(fs.readFileSync(join(owner, "stderr.bin")), Buffer.from([254]));
    const outcome = JSON.parse(fs.readFileSync(join(owner, "outcome.json"), "utf8"));
    assert.equal(outcome.status, 7);
    assert.equal(outcome.qualified, false);
  } finally {
    restore();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
test("an exhausted work window cannot launch a new setup command", async () => {
  const root = fs.mkdtempSync(join(tmpdir(), "tsrx-setup-expired-control-"));
  const now = Date.now(),
    restore = budgets(now - 1, now + 60_000, now + 240_000);
  try {
    await assert.rejects(
      runPhaseCommand({
        phase: "work",
        owner: join(root, "raw"),
        cwd: root,
        command: [process.execPath, "-e", 'require("node:fs").writeFileSync("launched","bad")'],
      }),
      /deadline/u,
    );
    assert.equal(fs.existsSync(join(root, "launched")), false);
  } finally {
    restore();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
