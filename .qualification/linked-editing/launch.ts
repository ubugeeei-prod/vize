import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { asNumber, asRecord, readJson } from "../../tools/support/json-value.ts";
import { capture } from "./capture.ts";
import { save } from "./plan.ts";
import { observeDriver } from "./driver-custody.ts";

assert.equal(process.platform, "linux");
assert.equal(process.version, "v24.14.0");
const root = process.env.VIZE_LINKED_ROOT;
assert(root && path.isAbsolute(root));
assert.equal(fs.realpathSync(root), root);
const budget = asRecord(readJson(path.join(root, "budget.json"))),
  deadline = asNumber(budget.workDeadlineMs);
assert.equal(deadline - asNumber(budget.startedMs), 80 * 60000);
const revision = process.env.DRIVER_SHA;
assert(revision);
const caller = (label: string) =>
  observeDriver({
    sourceRoot: fs.realpathSync(process.cwd()),
    evidence: path.join(root, "driver-custody"),
    label,
    revision,
    deadline,
    env: process.env,
  });
await caller("launch-before");
const result = await capture({
  evidence: path.join(root, "outer"),
  label: "work",
  argv: [process.execPath, path.join(import.meta.dirname, "run.ts")],
  cwd: process.cwd(),
  env: process.env,
  deadline,
});
save(path.join(root, "outer-result.json"), {
  ...result,
  finishedMs: Date.now(),
  deadline,
  performanceQualified: false,
  rootReviewRequired: true,
});
await caller("launch-after");
assert(result.passed, "outer work refusal/deadline/failure remains HOLD; no retry");
