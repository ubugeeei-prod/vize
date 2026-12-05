import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "yaml";

test("fallthrough partial process evidence survives cancellation without changing the job budget", () => {
  const workflow = parse(
    readFileSync(new URL("../../.github/workflows/pr-rust-products.yml", import.meta.url), "utf8"),
  );
  const job = workflow.jobs["pr-rust-shard"];
  assert.equal(job["timeout-minutes"], 20);
  const cohort = job.steps.findIndex(
    (step) => step.name === "Build and run the affected Rust test cohort",
  );
  const upload = job.steps.findIndex(
    (step) => step.name === "Preserve declaration fallthrough process evidence",
  );
  assert(
    cohort >= 0 && upload === cohort + 1,
    "partial evidence is transported before later post-test collectors",
  );
  const step = job.steps[upload];
  assert.equal(step.if, "${{ always() && matrix.cohort == 'typechecker' }}");
  assert.equal(step.with.path, job.steps[cohort].env.VIZE_FALLTHROUGH_EVIDENCE + "/");
  assert.equal(step.with["if-no-files-found"], "ignore");
  assert.equal(step.with["retention-days"], 7);
  assert.match(
    step.with.name,
    /\$\{\{ github.sha \}\}.*\$\{\{ github.run_id \}\}.*\$\{\{ github.run_attempt \}\}/u,
  );
});
