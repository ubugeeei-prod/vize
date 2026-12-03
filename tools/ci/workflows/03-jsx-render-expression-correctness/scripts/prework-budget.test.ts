/** Pure host guards only; no compiler/native/Rust/runtime module executes. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const bytes = fs.readFileSync(new URL("./prework-budget.ts", import.meta.url));
const observer = "a".repeat(40);
function run(mode: string, elapsedMinutes: number, ceiling: string, mutation = "") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "jsx-prework-budget-"));
  const evidence = path.join(root, "jsx-render-expression-correctness");
  fs.mkdirSync(evidence);
  const start = process.hrtime.bigint() - BigInt(elapsedMinutes) * 60n * 1_000_000_000n;
  const anchor = {
    schema: "vize.jsx-correctness.budget/v1", observer,
    startedNs: start.toString(),
    workDeadlineNs: (start + 80n * 60n * 1_000_000_000n).toString(),
    archiveDeadlineNs: (start + 90n * 60n * 1_000_000_000n).toString(),
  };
  if (mutation === "extended") anchor.workDeadlineNs = (start + 81n * 60n * 1_000_000_000n).toString();
  const output = path.join(root, "github-output");
  const result = spawnSync(process.execPath, ["--input-type=module"], {
    input: bytes, timeout: 5_000,
    env: { ...process.env, RUNNER_TEMP: root, GITHUB_SHA: mutation === "foreign" ? "b".repeat(40) : observer,
      GITHUB_OUTPUT: output, CORRECTNESS_BUDGET_PHASE: "control", CORRECTNESS_BUDGET_MODE: mode,
      CORRECTNESS_STEP_CEILING_MINUTES: ceiling },
  });
  assert.equal(result.signal, null);
  assert.equal(result.error, undefined);
  const receipt = JSON.parse(fs.readFileSync(path.join(evidence, "prework-budgets/control.json"), "utf8")) as {
    refused: boolean; remainingNs: string | null; minutes: number | null; nowNs: string; firstStepAnchor: typeof anchor;
  };
  return { root, output, result, receipt };
}
test("setup cap uses the original monotonic work origin and exact stage ceiling", () => {
  const row = run("work", 10, "5");
  try {
    assert.equal(row.result.status, 0, row.result.stderr.toString());
    assert.equal(row.receipt.refused, false);
    assert.equal(row.receipt.minutes, 5);
    assert.equal(BigInt(row.receipt.remainingNs!), BigInt(row.receipt.firstStepAnchor.workDeadlineNs) - BigInt(row.receipt.nowNs));
    assert.equal(fs.readFileSync(row.output, "utf8"), "minutes=5\n");
  } finally { fs.rmSync(row.root, { recursive: true }); }
});
test("archive cap reads the same original ninety-minute deadline", () => {
  const row = run("archive", 81, "10");
  try {
    assert.equal(row.result.status, 0, row.result.stderr.toString());
    assert.equal(row.receipt.refused, false);
    assert.equal(row.receipt.minutes, Number(BigInt(row.receipt.remainingNs!) / (60n * 1_000_000_000n)));
    assert.equal(BigInt(row.receipt.remainingNs!), BigInt(row.receipt.firstStepAnchor.archiveDeadlineNs) - BigInt(row.receipt.nowNs));
  } finally { fs.rmSync(row.root, { recursive: true }); }
});
for (const [name, mode, elapsed, ceiling, mutation] of [
  ["expired work refuses without publishing a usable timeout", "work", 81, "5", ""],
  ["future origin refuses instead of renewing the budget", "work", -1, "5", ""],
  ["changed eighty-minute work boundary refuses", "work", 10, "5", "extended"],
  ["foreign observer identity refuses", "work", 10, "5", "foreign"],
] as const) test(name, () => {
  const row = run(mode, elapsed, ceiling, mutation);
  try {
    assert.equal(row.result.status, 1);
    assert.equal(row.receipt.refused, true);
    assert.equal(fs.existsSync(row.output), false);
    assert(row.result.stderr.length > 0);
  } finally { fs.rmSync(row.root, { recursive: true }); }
});
