import assert from "node:assert/strict";
import { test } from "node:test";
import {
  qualifiedPlanDigest,
  type QualifiedInapplicableConsumerPlan,
} from "../differential/qualified-source-schema.ts";
import {
  createQualifiedSourceReceipt,
  verifyQualifiedProducer,
  verifyQualifiedSourceFinalizer,
} from "../differential/qualified-source.ts";
import { qualifiedSourceFixture } from "./support/qualified-source.ts";

function fixture() {
  const input = qualifiedSourceFixture();
  const identity = {
    ...input.plan.identity,
    event: "workflow_dispatch" as const,
    workflowRef: "owner/vize/.github/workflows/check.yml@refs/heads/main",
  };
  input.plan.identity = identity;
  input.receipt.identity = identity;
  input.expectation = { ...input.expectation, ...identity };
  input.run.event = identity.event;
  input.run.head_branch = "main";
  input.plan.referencedWorkflows.forEach((reference) => {
    reference.ref = "refs/heads/main";
  });
  input.run.referenced_workflows = structuredClone(input.plan.referencedWorkflows);
  input.plan.afterBoundarySkippedJobs = input.plan.afterBoundaryJobs
    .slice(1)
    .map((job): QualifiedInapplicableConsumerPlan => ({
      ...job,
      condition: {
        workflowPath: identity.workflowPath,
        expression:
          "${{ github.event_name == 'pull_request' || github.event_name == 'merge_group' }}",
        context: {
          event: identity.event,
          workflowRef: identity.workflowRef,
          retirementFull: false,
          deletionAudit: true,
        },
        value: false,
      },
    }));
  input.plan.afterBoundaryJobs = [
    input.plan.afterBoundaryJobs[0]!,
    { callPath: ["qualified-source-final"], matrix: {}, name: "qualified-source-final" },
  ];
  const template = input.jobs.jobs[7]!;
  for (const [index, job] of input.plan.afterBoundarySkippedJobs.entries())
    input.jobs.jobs.push({
      ...template,
      id: 103 + index,
      name: job.name,
      status: "queued",
      started_at: "2026-12-02T00:00:00Z",
    });
  input.jobs.jobs.push({
    ...template,
    id: 105,
    name: "qualified-source-final",
    status: "queued",
    started_at: "2026-12-02T00:00:00Z",
  });
  input.jobs.total_count = input.jobs.jobs.length;
  input.expectation.planSha256 = qualifiedPlanDigest(input.plan);
  input.receipt.planSha256 = input.expectation.planSha256;
  return input;
}

function finishConsumers(input: ReturnType<typeof fixture>) {
  input.jobs.jobs[7]!.status = "completed";
  input.jobs.jobs[7]!.conclusion = "success";
  input.jobs.jobs[7]!.completed_at = "2026-12-02T00:05:00Z";
  for (const index of [8, 9]) {
    input.jobs.jobs[index]!.status = "completed";
    input.jobs.jobs[index]!.conclusion = "skipped";
    // Real skipped API rows can have completion before their queue timestamp.
    input.jobs.jobs[index]!.completed_at = "2026-12-02T00:00:00Z";
  }
  input.jobs.jobs[10]!.status = "in_progress";
  input.jobs.jobs[10]!.started_at = "2026-12-02T00:06:00Z";
}

test("canonical future skips do not become source-producer prerequisites", () => {
  const input = fixture();
  input.jobs.jobs[5]!.status = "in_progress";
  input.jobs.jobs[5]!.conclusion = null;
  input.jobs.jobs[5]!.completed_at = null;
  input.jobs.jobs[7]!.status = "queued";
  input.jobs.jobs[7]!.started_at = "2026-12-02T00:00:00Z";
  const receipt = createQualifiedSourceReceipt(input);
  assert.equal(receipt.state, "unqualified");
  const sourceSkip = input.jobs.jobs[6]!;
  sourceSkip.status = "queued";
  sourceSkip.conclusion = null;
  assert.throws(() => createQualifiedSourceReceipt(input), /inapplicable job not terminal/);
});

test("future absence/queue remains provisional and cannot pass the final boundary", () => {
  const input = fixture();
  assert.equal(verifyQualifiedProducer(input).ready, true);
  assert.equal(verifyQualifiedSourceFinalizer(input, "qualified-source-final").ready, false);
  input.jobs.jobs.splice(8, 2);
  input.jobs.total_count = input.jobs.jobs.length;
  assert.equal(verifyQualifiedProducer(input).ready, true);
  assert.equal(verifyQualifiedSourceFinalizer(input, "qualified-source-final").ready, false);
});

test("finalizer requires real terminal skips and applicable successes without claiming completion", () => {
  const input = fixture();
  finishConsumers(input);
  const before = structuredClone(input);
  const result = verifyQualifiedSourceFinalizer(input, "qualified-source-final");
  assert.equal(result.ready, true, result.blockers.join("\n"));
  assert.deepEqual(input, before);
  assert.equal(input.run.conclusion, null);
  assert.equal(input.jobs.jobs[10]!.status, "in_progress");
  assert.equal(input.jobs.jobs[10]!.conclusion, null);
});

test("a predicted false consumer that later executes always rejects", () => {
  for (const conclusion of [null, "success", "failure", "cancelled"]) {
    const input = fixture();
    finishConsumers(input);
    input.jobs.jobs[8]!.status = conclusion === null ? "in_progress" : "completed";
    input.jobs.jobs[8]!.conclusion = conclusion;
    if (conclusion === null) input.jobs.jobs[8]!.completed_at = null;
    assert.equal(verifyQualifiedProducer(input).ready, false);
    assert.equal(verifyQualifiedSourceFinalizer(input, "qualified-source-final").ready, false);
  }
});

test("a completed parent cannot retain missing or queued canonical consumers", () => {
  const input = fixture();
  input.run.status = "completed";
  input.run.conclusion = "success";
  assert.equal(verifyQualifiedProducer(input).ready, false);
  finishConsumers(input);
  assert.equal(verifyQualifiedProducer(input).ready, false);
  input.jobs.jobs[10]!.status = "completed";
  input.jobs.jobs[10]!.conclusion = "success";
  input.jobs.jobs[10]!.completed_at = "2026-12-02T00:07:00Z";
  assert.equal(verifyQualifiedProducer(input).ready, true);
  input.jobs.jobs[8]!.status = "queued";
  input.jobs.jobs[8]!.conclusion = null;
  input.jobs.jobs[8]!.completed_at = null;
  assert.equal(verifyQualifiedProducer(input).ready, false);
});

test("canonical conditions bind source/event and cannot reclassify source jobs or MQ consumers", () => {
  const wrongEvent = fixture();
  wrongEvent.plan.afterBoundarySkippedJobs[0]!.condition.context.event = "merge_group";
  assert.equal(verifyQualifiedProducer(wrongEvent).ready, false);
  const source = fixture();
  source.plan.afterBoundarySkippedJobs[0]!.callPath = ["check-js"];
  source.plan.afterBoundarySkippedJobs[0]!.name = "check-js";
  assert.equal(verifyQualifiedProducer(source).ready, false);
  const queue = fixture();
  queue.plan.identity = { ...queue.plan.identity, event: "merge_group" };
  for (const job of queue.plan.afterBoundarySkippedJobs)
    job.condition.context.event = "merge_group";
  assert.equal(verifyQualifiedProducer(queue).ready, false);
});

test("queued false consumers cannot carry a conclusion or completion", () => {
  for (const field of ["conclusion", "completed_at"] as const) {
    const input = fixture();
    input.jobs.jobs[8]![field] = field === "conclusion" ? "skipped" : "2026-12-02T00:01:00Z";
    assert.equal(verifyQualifiedProducer(input).ready, false);
  }
});

test("finalizer cannot run before the actual audit/guard/report boundary", () => {
  const input = fixture();
  finishConsumers(input);
  input.jobs.jobs[10]!.started_at = "2026-12-02T00:04:59Z";
  assert.equal(verifyQualifiedSourceFinalizer(input, "qualified-source-final").ready, false);
  assert.equal(verifyQualifiedSourceFinalizer(input, "test-report").ready, false);
  input.jobs.jobs[7]!.conclusion = "skipped";
  assert.equal(verifyQualifiedSourceFinalizer(input, "qualified-source-final").ready, false);
});

test("finalizer identity requires the fixed root execution without a matrix", () => {
  for (const matrix of [false, true]) {
    const input = fixture();
    finishConsumers(input);
    const finalizer = input.plan.afterBoundaryJobs.at(-1)!;
    if (matrix) finalizer.matrix = { shard: 1 };
    else finalizer.callPath = ["full-qualification", "qualified-source-final"];
    input.expectation.planSha256 = qualifiedPlanDigest(input.plan);
    input.receipt.planSha256 = input.expectation.planSha256;
    assert.equal(verifyQualifiedSourceFinalizer(input, "qualified-source-final").ready, false);
  }
});
