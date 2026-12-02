import assert from "node:assert/strict";
import { test } from "node:test";
import { qualifiedPlanDigest } from "../differential/qualified-source-schema.ts";
import {
  createQualifiedSourceReceipt,
  verifyQualifiedProducer,
} from "../differential/qualified-source.ts";
import { qualifiedSourceFixture } from "./support/qualified-source.ts";

function preflight() {
  const input = qualifiedSourceFixture();
  const producer = input.jobs.jobs[5]!;
  producer.status = "in_progress";
  producer.conclusion = null;
  producer.completed_at = null;
  const consumer = input.jobs.jobs[7]!;
  consumer.status = "queued";
  consumer.started_at = "2026-12-02T00:00:00Z";
  input.plan.afterBoundaryWorkflows = [
    {
      path: `owner/vize/.github/workflows/level-deletion-readiness.yml@${input.expectation.sourceRevision}`,
      sha: input.expectation.sourceRevision,
      ref: "refs/heads/gh-readonly-queue/main/pr-1",
    },
  ];
  input.expectation.planSha256 = qualifiedPlanDigest(input.plan);
  return input;
}

test("preflight emits only an unqualified receipt without changing actual API states", () => {
  const input = preflight();
  input.run.status = "queued";
  const before = structuredClone(input);
  const receipt = createQualifiedSourceReceipt(input);
  assert.equal(receipt.state, "unqualified");
  assert.equal(receipt.producerJobId, 100);
  assert.equal("scope" in receipt, false);
  assert.equal("ready" in receipt, false);
  assert.deepEqual(input, before);
  assert.equal(verifyQualifiedProducer({ ...input, receipt }).ready, false);
});

test("the original unqualified receipt is accepted only after actual terminal producer success", () => {
  const input = preflight();
  const receipt = createQualifiedSourceReceipt(input);
  input.jobs.jobs[5]!.status = "completed";
  input.jobs.jobs[5]!.conclusion = "success";
  input.jobs.jobs[5]!.completed_at = "2026-12-02T00:03:00Z";
  input.jobs.jobs[7]!.status = "in_progress";
  input.jobs.jobs[7]!.started_at = "2026-12-02T00:04:00Z";
  input.run.referenced_workflows.push(...input.plan.afterBoundaryWorkflows);
  assert.equal(verifyQualifiedProducer({ ...input, receipt }).ready, true);
  assert.equal(receipt.state, "unqualified");
  assert.equal(input.run.conclusion, null);
  for (const conclusion of ["failure", "cancelled"]) {
    input.jobs.jobs[5]!.conclusion = conclusion;
    assert.equal(verifyQualifiedProducer({ ...input, receipt }).ready, false);
  }
});

test("preflight refuses missing, skipped, failed, cancelled or running source cells", () => {
  for (const conclusion of ["failure", "cancelled", "skipped", null]) {
    const input = preflight();
    input.jobs.jobs[4]!.conclusion = conclusion;
    if (conclusion === null) input.jobs.jobs[4]!.status = "in_progress";
    assert.throws(() => createQualifiedSourceReceipt(input));
  }
  const missing = preflight();
  missing.jobs.jobs.splice(4, 1);
  missing.jobs.total_count--;
  assert.throws(() => createQualifiedSourceReceipt(missing));
});

test("preflight requires its own actual running job and rejects premature consumers", () => {
  for (const status of ["queued", "completed"]) {
    const input = preflight();
    input.jobs.jobs[5]!.status = status;
    assert.throws(() => createQualifiedSourceReceipt(input));
  }
  const premature = preflight();
  premature.jobs.jobs[7]!.status = "in_progress";
  assert.throws(() => createQualifiedSourceReceipt(premature));
});

test("post-boundary references cannot waive missing source workflows or add foreign code", () => {
  const missing = preflight();
  missing.run.referenced_workflows = [...missing.plan.afterBoundaryWorkflows];
  assert.throws(() => createQualifiedSourceReceipt(missing), /source workflow/);
  const unplanned = preflight();
  unplanned.run.referenced_workflows.push({
    path: `owner/vize/.github/workflows/foreign.yml@${unplanned.expectation.sourceRevision}`,
    sha: unplanned.expectation.sourceRevision,
    ref: "refs/heads/other",
  });
  assert.throws(() => createQualifiedSourceReceipt(unplanned), /post-boundary workflow/);
});

test("a receipt cannot declare its own qualification or claim to complete the parent", () => {
  const input = preflight();
  const receipt = createQualifiedSourceReceipt(input);
  assert.equal(
    verifyQualifiedProducer({ ...input, receipt: { ...receipt, state: "qualified" } }).ready,
    false,
  );
  input.run.status = "completed";
  input.run.conclusion = "success";
  assert.throws(() => createQualifiedSourceReceipt(input), /source parent/);
});
