import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { executionAdmission, loadPlan, save } from "./plan.ts";
const p = loadPlan();
executionAdmission(p);
const [evidence, cohort] = process.argv.slice(2);
assert(evidence && path.isAbsolute(evidence) && p.cohorts.some((c) => c.id === cohort));
assert.equal(process.env.VIZE_ORIGINAL_COHORT_OUTCOME, "failure");
assert.equal(process.env.INSTA_FORCE_PASS, "0");
const module = await import(
  pathToFileURL(
    path.join(process.cwd(), "tools/support/compat/github/capture-callable-props-snapshots.ts"),
  ).href
);
const receipt = await module.captureCallableProps(
  process.cwd(),
  evidence,
  cohort,
  p.productSource.sha,
);
assert.equal(receipt.source, p.productSource.sha);
assert.equal(receipt.eventSha, process.env.GITHUB_SHA);
assert.equal(receipt.workflowFileSha, process.env.GITHUB_WORKFLOW_SHA);
save(path.join(evidence, "observer-return.json"), receipt);
console.log(JSON.stringify({ cohort, failures: receipt.failures.length, qualified: false }));
process.exitCode = receipt.failures.length ? 1 : 0;
