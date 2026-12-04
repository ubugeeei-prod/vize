// This file deliberately uses the JavaScript subset of strict TypeScript so the
// runner's existing Node can enforce setup deadlines before setup-node runs.
// Invoke as: node --input-type=module < this-file.ts
import assert from "node:assert/strict";
import { appendFileSync, writeFileSync } from "node:fs";

const startedSeconds = Number(process.env.VIZE_QUALIFICATION_STARTED_SECONDS);
const nowSeconds = Math.floor(Date.now() / 1000);
const ceilingMinutes = Number(process.env.VIZE_QUALIFICATION_STEP_CEILING_MINUTES);
const deadlineSeconds = startedSeconds + 64 * 60;
const remainingSeconds = deadlineSeconds - nowSeconds;
const minutes = Math.min(ceilingMinutes, Math.floor(remainingSeconds / 60));
const receipt = process.env.VIZE_QUALIFICATION_BUDGET_RECEIPT;
const output = process.env.GITHUB_OUTPUT;
assert(receipt && output, "budget receipt and GitHub output paths are mandatory");
const state = { startedSeconds, nowSeconds, deadlineSeconds, remainingSeconds, ceilingMinutes, minutes, controllerMinutes: minutes + 1, jobMinutes: 75, workMinutes: 64, reserveMinutes: 11, uploadMinutes: 7, cleanupAndSchedulingReserveMinutes: 4 };
// Persist the actual clock and refusal inputs before asserting any admission.
writeFileSync(receipt, JSON.stringify(state, null, 2) + "\n", { flag: "wx" });
assert(Number.isSafeInteger(startedSeconds) && startedSeconds > 0 && nowSeconds >= startedSeconds, "invalid or future work anchor");
assert(Number.isSafeInteger(ceilingMinutes) && ceilingMinutes >= 1 && ceilingMinutes <= 64, "invalid step ceiling");
assert(Number.isSafeInteger(minutes) && minutes >= 1, "less than one complete work minute remains; preserve cleanup/upload reserve");
appendFileSync(output, `minutes=${minutes}\ncontroller-minutes=${minutes + 1}\n`);
