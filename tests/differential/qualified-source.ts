// This boundary authenticates an independently planned full source producer.
// A receipt or collected bundle cannot supply its own trusted expectation.
import assert from "node:assert/strict";
import { jsonArray, jsonRecord, jsonText, positiveInteger } from "./deletion-evidence-schema.ts";
import type { VerifiedSourceScope } from "./deletion-source-scope.ts";
import {
  digest,
  qualifiedIdentityFromUnknown,
  qualifiedPlanDigest,
  qualifiedPlanFromUnknown,
  qualifiedReceiptFromUnknown,
  type QualifiedSourceExpectation,
  type QualifiedSourceIdentity,
  type QualifiedSourceReceipt,
} from "./qualified-source-schema.ts";

interface SourceJob {
  id: number;
  name: string;
  status: string;
  conclusion: unknown;
  startedAt: number | null;
  completedAt: number | null;
}

function sameIdentity(actual: QualifiedSourceIdentity, expected: QualifiedSourceIdentity): void {
  assert.deepEqual(actual, expected, "source/workflow/run identity differs from trusted context");
}

function timestamp(value: unknown, label: string): number {
  const text = jsonText(value, label);
  assert.match(text, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/);
  const time = Date.parse(text);
  assert(Number.isFinite(time), label);
  assert.equal(new Date(time).toISOString().replace(".000Z", "Z"), text.replace(".000Z", "Z"));
  return time;
}

function sourceJobsFromApi(value: unknown, expected: QualifiedSourceIdentity): SourceJob[] {
  const response = jsonRecord(value, "attempt-specific source jobs API");
  const jobs = jsonArray(response.jobs, "source jobs");
  assert.equal(response.total_count, jobs.length, "complete paginated job inventory required");
  const result = jobs.map((value): SourceJob => {
    const job = jsonRecord(value, "source job");
    assert.equal(job.run_id, expected.runId, "cross-run source job");
    assert.equal(job.run_attempt, expected.runAttempt, "mixed/old source attempt");
    assert.equal(job.head_sha, expected.sourceRevision, "cross-source job");
    return {
      id: positiveInteger(job.id, "source job ID"),
      name: jsonText(job.name, "source job name"),
      status: jsonText(job.status, "source job status"),
      conclusion: job.conclusion,
      startedAt: job.started_at == null ? null : timestamp(job.started_at, "job start"),
      completedAt: job.completed_at == null ? null : timestamp(job.completed_at, "job completion"),
    };
  });
  assert.equal(new Set(result.map((job) => job.id)).size, result.length, "duplicate source job ID");
  assert.equal(
    new Set(result.map((job) => job.name)).size,
    result.length,
    "ambiguous source job name",
  );
  return result;
}

function completedSuccess(job: SourceJob | undefined, name: string): SourceJob {
  assert(job, `missing source job: ${name}`);
  assert.equal(job.status, "completed", `source job is not terminal: ${name}`);
  assert.equal(job.conclusion, "success", `source job did not succeed: ${name}`);
  assert(job.startedAt !== null && job.completedAt !== null, `missing job timestamps: ${name}`);
  assert(job.startedAt <= job.completedAt, `invalid job ordering: ${name}`);
  return job;
}

export interface QualifiedProducerInput {
  plan: unknown;
  receipt: unknown;
  expectation: QualifiedSourceExpectation;
  run: unknown;
  jobs: unknown;
  // The Git commits API object for the intended source, independently fetched.
  commit: unknown;
}

export interface QualifiedProducerAssessment {
  ready: boolean;
  blockers: string[];
  scope?: VerifiedSourceScope;
}

export type QualifiedSourceContextInput = Omit<QualifiedProducerInput, "receipt">;

function sourceProducer(
  job: SourceJob | undefined,
  name: string,
  phase: "preflight" | "completed",
): SourceJob {
  if (phase === "completed") return completedSuccess(job, name);
  assert(job, `missing actual source producer: ${name}`);
  assert.equal(job.status, "in_progress", "receipt producer must actually be running");
  assert.equal(job.conclusion, null, "running producer cannot claim success");
  assert(job.startedAt !== null, "actual producer start required");
  assert.equal(job.completedAt, null, "running producer cannot claim completion");
  return job;
}

function validateSourceContext(
  input: QualifiedSourceContextInput,
  phase: "preflight" | "completed",
) {
  const expected = qualifiedIdentityFromUnknown(input.expectation);
  assert.equal(expected.workflowSha, expected.sourceRevision, "foreign source driver refused");
  const plan = qualifiedPlanFromUnknown(input.plan);
  sameIdentity(plan.identity, expected);
  const expectedDigest = digest(input.expectation.planSha256, "trusted pre-run plan digest");
  assert.equal(qualifiedPlanDigest(input.plan), expectedDigest, "stale/untrusted source plan");
  assert.equal(
    plan.closureSha256,
    digest(input.expectation.closureSha256, "trusted source closure digest"),
    "stale workflow closure",
  );

  const run = jsonRecord(input.run, "source run API");
  assert.equal(run.id, expected.runId, "source run ID");
  assert.equal(run.run_attempt, expected.runAttempt, "superseded source attempt");
  assert.equal(run.head_sha, expected.sourceRevision, "source run revision");
  assert.equal(run.event, expected.event, "source run event");
  assert.equal(run.path, expected.workflowPath, "source workflow path");
  assert.equal(jsonRecord(run.repository, "source repository API").full_name, expected.repository);
  assert.equal(
    jsonRecord(run.head_repository, "head repository API").full_name,
    expected.repository,
    "foreign source repository",
  );
  const ref = expected.workflowRef.split("@refs/")[1];
  assert(ref);
  assert.equal(run.head_branch, ref.replace(/^(?:heads|tags)\//, ""), "source workflow ref");
  assert(
    ((run.status === "queued" || run.status === "in_progress") && run.conclusion === null) ||
      (phase === "completed" && run.status === "completed" && run.conclusion === "success"),
    "source parent failed/cancelled or is not running",
  );
  const headCommit = jsonRecord(run.head_commit, "source run commit");
  assert.equal(headCommit.id, expected.sourceRevision, "source run commit ID");
  assert.equal(headCommit.tree_id, expected.sourceTree, "source run tree");
  const commit = jsonRecord(input.commit, "source Git commit API");
  assert.equal(commit.sha, expected.sourceRevision, "source Git commit");
  assert.equal(jsonRecord(commit.tree, "source Git tree API").sha, expected.sourceTree);

  const references = jsonArray(run.referenced_workflows, "actual referenced workflows").map(
    (value) => {
      const reference = jsonRecord(value, "actual workflow reference");
      return {
        path: jsonText(reference.path, "actual workflow path"),
        sha: jsonText(reference.sha, "actual workflow revision"),
        ref: jsonText(reference.ref, "actual workflow ref"),
      };
    },
  );
  const actualReferences = new Map(references.map((reference) => [reference.path, reference]));
  assert.equal(actualReferences.size, references.length, "duplicate actual workflow reference");
  for (const reference of plan.referencedWorkflows) {
    assert.deepEqual(
      actualReferences.get(reference.path),
      reference,
      "missing/cross-source source workflow",
    );
    actualReferences.delete(reference.path);
  }
  const allowedAfter = new Map(
    plan.afterBoundaryWorkflows.map((reference) => [reference.path, reference]),
  );
  for (const [path, reference] of actualReferences)
    assert.deepEqual(
      allowedAfter.get(path),
      reference,
      "unplanned/cross-source post-boundary workflow",
    );

  const jobs = sourceJobsFromApi(input.jobs, expected);
  const byName = new Map(jobs.map((job) => [job.name, job]));
  const producer = sourceProducer(byName.get(plan.producerJobName), plan.producerJobName, phase);
  const actualSources = plan.requiredJobs.map(({ name }) =>
    completedSuccess(byName.get(name), name),
  );

  for (const job of actualSources)
    assert(
      job.completedAt !== null &&
        producer.startedAt !== null &&
        job.completedAt <= producer.startedAt,
      `producer started before complete source closure: ${job.name}`,
    );
  for (const { name } of plan.skippedJobs) {
    const job = byName.get(name);
    assert(job, `missing explicitly inapplicable job: ${name}`);
    assert.equal(job.status, "completed", `inapplicable job not terminal: ${name}`);
    assert.equal(job.conclusion, "skipped", `inapplicable job executed unexpectedly: ${name}`);
  }
  const parentCompleted = run.status === "completed";
  for (const { name } of plan.afterBoundarySkippedJobs) {
    const job = byName.get(name);
    if (!job) {
      assert(!parentCompleted, `missing final skipped consumer: ${name}`);
      continue;
    }
    if (!parentCompleted && job.status === "queued") {
      assert.equal(job.conclusion, null, `queued false consumer has a conclusion: ${name}`);
      assert.equal(job.completedAt, null, `queued false consumer has completed: ${name}`);
    } else {
      assert.equal(job.status, "completed", `inapplicable consumer executed: ${name}`);
      assert.equal(job.conclusion, "skipped", `inapplicable consumer was not skipped: ${name}`);
    }
  }
  if (parentCompleted)
    for (const { name } of plan.afterBoundaryJobs) completedSuccess(byName.get(name), name);
  const allowedNames = new Set([
    ...plan.requiredJobs.map((job) => job.name),
    ...plan.skippedJobs.map((job) => job.name),
    ...plan.afterBoundaryJobs.map((job) => job.name),
    ...plan.afterBoundarySkippedJobs.map((job) => job.name),
    plan.producerJobName,
  ]);
  for (const job of jobs) {
    assert(allowedNames.has(job.name), `unplanned API job: ${job.name}`);
    if (plan.afterBoundaryJobs.some((planned) => planned.name === job.name)) {
      if (job.status === "queued") {
        // GitHub can report created_at as started_at for a queued leaf. This
        // is a queue timestamp, not proof that the consumer executed early.
        assert.equal(job.conclusion, null, `queued consumer has a conclusion: ${job.name}`);
        assert.equal(job.completedAt, null, `queued consumer has completed: ${job.name}`);
      } else {
        assert(
          job.status === "in_progress" || job.status === "completed",
          `unknown post-boundary job state: ${job.name}`,
        );
        assert.equal(
          job.conclusion,
          job.status === "completed" ? "success" : null,
          `post-boundary consumer failed/cancelled: ${job.name}`,
        );
        assert(
          producer.completedAt !== null &&
            job.startedAt !== null &&
            job.startedAt >= producer.completedAt,
          `post-boundary job started before successful producer: ${job.name}`,
        );
        if (job.status === "in_progress") assert.equal(job.completedAt, null);
        else assert(job.completedAt !== null && job.completedAt >= job.startedAt);
      }
    }
  }
  return {
    plan,
    expected,
    expectedDigest,
    producer,
    byName,
    sourceJobs: actualSources
      .map(({ id, name }) => ({ id, name }))
      .toSorted((a, b) => a.name.localeCompare(b.name)),
  };
}

export function createQualifiedSourceReceipt(
  input: QualifiedSourceContextInput,
): QualifiedSourceReceipt {
  const context = validateSourceContext(input, "preflight");
  return {
    schema: "vize.qualified-source-receipt",
    version: 1,
    state: "unqualified",
    identity: context.expected,
    planSha256: context.expectedDigest,
    producerJobId: context.producer.id,
    producerJobName: context.producer.name,
    sourceJobs: context.sourceJobs,
  };
}

export function verifyQualifiedProducer(
  input: QualifiedProducerInput,
): QualifiedProducerAssessment {
  try {
    const receipt = qualifiedReceiptFromUnknown(input.receipt);
    const context = validateSourceContext(input, "completed");
    sameIdentity(receipt.identity, context.expected);
    assert.equal(receipt.planSha256, context.expectedDigest, "receipt has another source plan");
    assert.equal(receipt.producerJobName, context.producer.name, "unexpected producer job");
    assert.equal(receipt.producerJobId, context.producer.id, "receipt has another producer job ID");
    assert.deepEqual(
      receipt.sourceJobs.toSorted((a, b) => a.name.localeCompare(b.name)),
      context.sourceJobs,
      "receipt source job identities differ",
    );
    return { ready: true, blockers: [], scope: context.plan.scope };
  } catch (error) {
    return { ready: false, blockers: [error instanceof Error ? error.message : String(error)] };
  }
}

// This verifies the finalizer's real in-progress state. Its successful API
// conclusion is still produced only when the actual job finishes normally.
export function verifyQualifiedSourceFinalizer(
  input: QualifiedProducerInput,
  finalizerJobName: string,
): QualifiedProducerAssessment {
  try {
    assert.equal(finalizerJobName, "qualified-source-final", "fixed finalizer role required");
    const source = verifyQualifiedProducer(input);
    assert(source.ready, source.blockers.join("\n"));
    const context = validateSourceContext(input, "completed");
    const planned = context.plan.afterBoundaryJobs.find((job) => job.name === finalizerJobName);
    assert(planned, "canonical finalizer job required");
    assert.deepEqual(planned.callPath, [finalizerJobName], "root finalizer execution required");
    assert.deepEqual(planned.matrix, {}, "finalizer must not be an ambiguous matrix job");
    const finalizer = context.byName.get(finalizerJobName);
    assert(finalizer, "actual finalizer API job required");
    assert.equal(finalizer.status, "in_progress", "finalizer must actually be executing");
    assert.equal(finalizer.conclusion, null, "running finalizer cannot claim success");
    assert(finalizer.startedAt !== null && finalizer.completedAt === null);
    for (const { name } of context.plan.afterBoundaryJobs) {
      if (name === finalizerJobName) continue;
      const job = completedSuccess(context.byName.get(name), name);
      assert(
        job.completedAt !== null && job.completedAt <= finalizer.startedAt,
        "finalizer must follow all applicable consumers",
      );
    }
    for (const { name } of context.plan.afterBoundarySkippedJobs) {
      const job = context.byName.get(name);
      assert(job, `missing terminal inapplicable consumer: ${name}`);
      assert.equal(job.status, "completed", `false consumer not terminal: ${name}`);
      assert.equal(job.conclusion, "skipped", `false consumer executed: ${name}`);
    }
    return { ready: true, blockers: [], scope: context.plan.scope };
  } catch (error) {
    return { ready: false, blockers: [error instanceof Error ? error.message : String(error)] };
  }
}
