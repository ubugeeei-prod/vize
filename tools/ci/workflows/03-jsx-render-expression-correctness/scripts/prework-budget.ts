// JavaScript subset of strict TypeScript: runnable before pinned Node setup.
// Uses the SAME first-step monotonic origin; this leaf never renews a budget.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.env.RUNNER_TEMP;
const phase = process.env.CORRECTNESS_BUDGET_PHASE;
assert(root && phase && /^[a-z0-9-]+$/u.test(phase));
const evidence = path.join(root, "jsx-render-expression-correctness");
const directory = path.join(evidence, "prework-budgets");
fs.mkdirSync(directory, { recursive: true });
const now = process.hrtime.bigint();
const mode = process.env.CORRECTNESS_BUDGET_MODE;
const ceilingText = process.env.CORRECTNESS_STEP_CEILING_MINUTES;
const output = process.env.GITHUB_OUTPUT;
let firstStepAnchor;
let remainingNs;
let failure;
let minutes;
try {
  assert(output, "actual GitHub timeout output required");
  const bytes = fs.readFileSync(path.join(evidence, "first-step-budget.json"));
  const anchor = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  firstStepAnchor = anchor;
  assert(anchor && typeof anchor === "object" && !Array.isArray(anchor));
  assert.equal(anchor.schema, "vize.jsx-correctness.budget/v1");
  assert.equal(anchor.observer, process.env.GITHUB_SHA);
  assert(process.env.GITHUB_SHA);
  assert(typeof anchor.startedNs === "string" && /^[0-9]+$/u.test(anchor.startedNs));
  assert(typeof anchor.workDeadlineNs === "string" && /^[0-9]+$/u.test(anchor.workDeadlineNs));
  assert(typeof anchor.archiveDeadlineNs === "string" && /^[0-9]+$/u.test(anchor.archiveDeadlineNs));
  const started = BigInt(anchor.startedNs);
  const work = BigInt(anchor.workDeadlineNs);
  const archive = BigInt(anchor.archiveDeadlineNs);
  assert.equal(work - started, 80n * 60n * 1_000_000_000n);
  assert.equal(archive - work, 10n * 60n * 1_000_000_000n);
  assert(now >= started, "first-step origin cannot be in the future");
  assert(mode === "work" || mode === "archive", "unknown budget boundary");
  const ceiling = Number(ceilingText);
  assert(Number.isSafeInteger(ceiling) && ceiling >= 1 && ceiling <= (mode === "work" ? 80 : 10));
  const remaining = (mode === "work" ? work : archive) - now;
  remainingNs = remaining.toString();
  minutes = Math.min(ceiling, Number(remaining / (60n * 1_000_000_000n)));
  assert(Number.isSafeInteger(minutes) && minutes >= 1, "no complete minute remains before the original deadline");

} catch (error) {
  failure = error;

}
const state = {
  phase, mode, ceilingText, nowNs: now.toString(), observer: process.env.GITHUB_SHA,
  firstStepAnchor: firstStepAnchor ?? null, remainingNs: remainingNs ?? null,
  minutes: minutes ?? null, refused: failure !== undefined,
  failure: failure === undefined ? null : String(failure),
};
fs.writeFileSync(path.join(directory, phase + ".json"), JSON.stringify(state, null, 2) + "\n", { flag: "wx" });
if (failure !== undefined) throw failure;
assert(minutes !== undefined && output);
fs.appendFileSync(output, "minutes=" + minutes + "\n");
