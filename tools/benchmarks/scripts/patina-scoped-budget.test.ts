import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

const source = readFileSync(new URL("./patina-scoped-budget.ts", import.meta.url));
function invoke(elapsed: number, ceiling: string) {
  const directory = mkdtempSync(join(tmpdir(), "patina-step-budget-"));
  const receipt = join(directory, "receipt.json"), output = join(directory, "github-output");
  const started = Math.floor(Date.now() / 1000) - elapsed;
  const result = spawnSync(process.execPath, ["--input-type=module"], { input: source, env: { ...process.env, VIZE_QUALIFICATION_STARTED_SECONDS: String(started), VIZE_QUALIFICATION_STEP_CEILING_MINUTES: ceiling, VIZE_QUALIFICATION_BUDGET_RECEIPT: receipt, GITHUB_OUTPUT: output }, timeout: 5000 });
  assert.equal(result.signal, null); assert.equal(result.error, undefined);
  return { directory, receipt, output, started, result };
}

test("setup cap derives from the actual remaining clock and the requested ceiling", () => {
  const run = invoke(600, "5");
  try {
    assert.equal(run.result.status, 0, run.result.stderr.toString());
    const receipt = JSON.parse(readFileSync(run.receipt, "utf8")) as { minutes: number; remainingSeconds: number; deadlineSeconds: number; nowSeconds: number };
    assert.equal(receipt.minutes, 5); assert.equal(receipt.deadlineSeconds, run.started + 64 * 60);
    assert.equal(receipt.remainingSeconds, receipt.deadlineSeconds - receipt.nowSeconds);
    assert.equal(readFileSync(run.output, "utf8"), "minutes=5\ncontroller-minutes=6\n");
  } finally { rmSync(run.directory, { recursive: true }); }
});
test("controller cap includes at most one cleanup minute within the original eleven minute reserve", () => {
  const run = invoke(645, "64");
  try {
    assert.equal(run.result.status, 0, run.result.stderr.toString());
    const receipt = JSON.parse(readFileSync(run.receipt, "utf8")) as { minutes: number; remainingSeconds: number; controllerMinutes: number; uploadMinutes: number; jobMinutes: number; workMinutes: number };
    assert.equal(receipt.minutes, Math.floor(receipt.remainingSeconds / 60));
    assert.equal(receipt.controllerMinutes, receipt.minutes + 1);
    assert(receipt.controllerMinutes * 60 <= receipt.remainingSeconds + 60);
    assert.equal(receipt.uploadMinutes, 7); assert.equal(receipt.jobMinutes, 75); assert.equal(receipt.workMinutes, 64);
  } finally { rmSync(run.directory, { recursive: true }); }
});
for (const [name, elapsed, ceiling] of [
  ["sub-minute remaining setup refuses and retains the actual clock", 63 * 60 + 30, "5"],
  ["expired work refuses instead of consuming the upload reserve", 64 * 60 + 30, "5"],
  ["future anchors cannot extend the work budget", -30, "5"],
  ["invalid step ceilings cannot extend the work budget", 600, "65"],
] as const) test(name, () => {
  const run = invoke(elapsed, ceiling);
  try { assert.equal(run.result.status, 1); assert(existsSync(run.receipt)); assert(!existsSync(run.output)); assert(run.result.stderr.length > 0); }
  finally { rmSync(run.directory, { recursive: true }); }
});
