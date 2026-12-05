import assert from "node:assert/strict";
import { test } from "node:test";
import { summarizeOriginalInstructionRuns } from "./native-checker-instruction-attribution.mjs";

const makeRuns = () =>
  Array.from({ length: 3 }, (_, index) => ({
    index,
    rows: ["recovery", "broken_sibling"].flatMap((caseName) =>
      Array.from({ length: 4 }, (_, block) => block).flatMap((block) =>
        ["baseline_", "candidate", "control_a", "control_b"].map((arm) => ({
          caseName,
          block,
          arm,
          instructions: arm === "candidate" ? 110 : 100,
        })),
      ),
    ),
  }));
void test("all twelve original ratios remain, including an adverse tail", () => {
  const runs = makeRuns();
  runs[2].rows.find(
    (r) => r.caseName === "recovery" && r.block === 3 && r.arm === "candidate",
  ).instructions = 400;
  const result = summarizeOriginalInstructionRuns(runs);
  assert.equal(result.recovery.pairedRatios.length, 12);
  assert.equal(result.recovery.pairedRatios[11], 4);
  assert.equal(result.recovery.medianPairedRatio, 1.1);
  assert.equal(result.recovery.medianControlRatio, 1);
});
void test("missing, duplicated and zero-work windows cannot produce a summary", () => {
  const missing = makeRuns();
  missing[0].rows.pop();
  assert.throws(() => summarizeOriginalInstructionRuns(missing));
  const duplicate = makeRuns();
  duplicate[0].rows[1] = { ...duplicate[0].rows[0] };
  assert.throws(() => summarizeOriginalInstructionRuns(duplicate));
  const zero = makeRuns();
  zero[0].rows[1].instructions = 0;
  assert.throws(() => summarizeOriginalInstructionRuns(zero));
});
