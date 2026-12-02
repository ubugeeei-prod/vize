import assert from "node:assert/strict";
import { jsonArray, jsonRecord, jsonText, positiveInteger } from "./deletion-evidence-schema.ts";
import {
  deletionSourceScopeFromUnknown,
  type VerifiedSourceScope,
} from "./deletion-source-scope.ts";
import { sha256 } from "./sha256.ts";

export interface QualifiedSourceIdentity {
  repository: string;
  sourceRevision: string;
  sourceTree: string;
  workflowPath: string;
  workflowRef: string;
  workflowSha: string;
  event: "merge_group" | "schedule" | "workflow_dispatch";
  runId: number;
  runAttempt: number;
}

export interface QualifiedWorkflowReference {
  path: string;
  sha: string;
  ref: string;
}

export interface QualifiedJobPlan {
  // Reusable execution paths remain distinct even when they share source files.
  callPath: string[];
  matrix: Record<string, QualifiedMatrixValue>;
  name: string;
}

export type QualifiedMatrixValue =
  | string
  | number
  | boolean
  | null
  | QualifiedMatrixValue[]
  | { [key: string]: QualifiedMatrixValue };

export interface QualifiedInapplicableConsumerPlan extends QualifiedJobPlan {
  condition: {
    workflowPath: string;
    expression: string;
    context: Record<string, QualifiedMatrixValue>;
    value: false;
  };
}

export interface QualifiedSourcePlan {
  schema: "vize.qualified-source-plan";
  version: 1;
  identity: QualifiedSourceIdentity;
  closureSha256: string;
  producerJobName: string;
  requiredJobs: QualifiedJobPlan[];
  skippedJobs: QualifiedJobPlan[];
  afterBoundaryJobs: QualifiedJobPlan[];
  afterBoundarySkippedJobs: QualifiedInapplicableConsumerPlan[];
  referencedWorkflows: QualifiedWorkflowReference[];
  afterBoundaryWorkflows: QualifiedWorkflowReference[];
  scope: VerifiedSourceScope;
}

export interface QualifiedSourceReceipt {
  schema: "vize.qualified-source-receipt";
  version: 1;
  state: "unqualified";
  identity: QualifiedSourceIdentity;
  planSha256: string;
  producerJobId: number;
  producerJobName: string;
  sourceJobs: { id: number; name: string }[];
}

export interface QualifiedSourceExpectation extends QualifiedSourceIdentity {
  // Supplied by the authenticated pre-run planner/context, never by an artifact.
  planSha256: string;
  closureSha256: string;
}

export function gitSha(value: unknown, label: string): string {
  const result = jsonText(value, label);
  assert.match(result, /^[0-9a-f]{40}$/);
  return result;
}

export function digest(value: unknown, label: string): string {
  const result = jsonText(value, label);
  assert.match(result, /^[0-9a-f]{64}$/);
  return result;
}

function names(value: unknown, label: string): string[] {
  const result = jsonArray(value, label).map((value) => jsonText(value, label));
  assert(
    result.every((name) => name.length > 0 && !/[\r\n]/.test(name)),
    label,
  );
  assert.equal(new Set(result).size, result.length, `duplicate ${label}`);
  return result.sort();
}

function jobPlans(value: unknown, label: string): QualifiedJobPlan[] {
  return jsonArray(value, label)
    .map((value) => {
      const job = jsonRecord(value, label);
      const callPath = jsonArray(job.callPath, "workflow call path").map((value) =>
        jsonText(value, "workflow call ID"),
      );
      assert(callPath.length > 0 && callPath.every((id) => /^[\w.-]+$/.test(id)));
      const matrix = matrixRecord(job.matrix);
      return {
        callPath,
        matrix: Object.fromEntries(
          Object.keys(matrix)
            .sort()
            .map((key) => [key, matrixValue(matrix[key])]),
        ),
        name: names([job.name], label)[0]!,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function matrixValue(value: unknown): QualifiedMatrixValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    assert(Number.isFinite(value), "finite matrix number required");
    return value;
  }
  if (Array.isArray(value)) return value.map((item: unknown) => matrixValue(item));
  const record = matrixRecord(value);
  return Object.fromEntries(
    Object.keys(record)
      .sort()
      .map((key) => [key, matrixValue(record[key])]),
  );
}

function matrixRecord(value: unknown): Record<string, unknown> {
  const record = jsonRecord(value, "plain JSON source matrix object");
  assert(
    Object.getPrototypeOf(record) === Object.prototype || Object.getPrototypeOf(record) === null,
    "plain JSON source matrix object required",
  );
  return record;
}

function inapplicableConsumers(
  value: unknown,
  identity: QualifiedSourceIdentity,
): QualifiedInapplicableConsumerPlan[] {
  const raw = jsonArray(value, "canonically inapplicable consumers");
  const jobs = jobPlans(raw, "canonically inapplicable consumer");
  const byName = new Map(
    raw.map((value) => {
      const job = jsonRecord(value, "inapplicable consumer");
      return [jsonText(job.name, "inapplicable consumer name"), job];
    }),
  );
  return jobs.map((job) => {
    assert(
      job.callPath.length === 1 &&
        ["level-deletion-audit", "legacy-deletion-guard", "test-report"].includes(
          job.callPath[0]!,
        ) &&
        job.name === job.callPath[0],
      "only canonical root consumers may be deferred; source jobs and finalizer cannot be reclassified",
    );
    const condition = jsonRecord(byName.get(job.name)?.condition, "canonical consumer condition");
    const workflowPath = jsonText(condition.workflowPath, "condition workflow path");
    assert.equal(
      workflowPath,
      identity.workflowPath,
      "inapplicable consumer has another owning workflow",
    );
    const expression = jsonText(condition.expression, "original job condition");
    assert(expression.trim().length > 0, "a false condition cannot be inferred from absence");
    assert.equal(condition.value, false, "source-planned false condition required");
    const context = matrixRecord(condition.context);
    assert.equal(context.event, identity.event, "consumer condition has another event");
    assert.equal(
      context.workflowRef,
      identity.workflowRef,
      "consumer condition has another source ref",
    );
    return {
      ...job,
      condition: {
        workflowPath,
        expression,
        value: false,
        context: Object.fromEntries(
          Object.keys(context)
            .sort()
            .map((key) => [key, matrixValue(context[key])]),
        ),
      },
    };
  });
}

export function qualifiedIdentityFromUnknown(value: unknown): QualifiedSourceIdentity {
  const identity = jsonRecord(value, "qualified source identity");
  const repository = jsonText(identity.repository, "source repository");
  assert.match(repository, /^[\w.-]+\/[\w.-]+$/);
  const workflowPath = jsonText(identity.workflowPath, "source workflow path");
  assert.equal(workflowPath, ".github/workflows/check.yml", "production Check workflow required");
  const workflowRef = jsonText(identity.workflowRef, "source workflow ref");
  assert(
    workflowRef.startsWith(`${repository}/${workflowPath}@refs/heads/`) ||
      workflowRef.startsWith(`${repository}/${workflowPath}@refs/tags/`),
    "qualified workflow ref must identify its production source",
  );
  const event = identity.event;
  assert(
    event === "merge_group" || event === "schedule" || event === "workflow_dispatch",
    "ordinary PR subsets cannot qualify source",
  );
  return {
    repository,
    sourceRevision: gitSha(identity.sourceRevision, "source revision"),
    sourceTree: gitSha(identity.sourceTree, "source tree"),
    workflowPath,
    workflowRef,
    workflowSha: gitSha(identity.workflowSha, "workflow revision"),
    event,
    runId: positiveInteger(identity.runId, "source run"),
    runAttempt: positiveInteger(identity.runAttempt, "source attempt"),
  };
}

function workflowReferences(
  value: unknown,
  identity: QualifiedSourceIdentity,
): QualifiedWorkflowReference[] {
  const references = jsonArray(value, "referenced workflows").map(
    (value): QualifiedWorkflowReference => {
      const reference = jsonRecord(value, "referenced workflow");
      const path = jsonText(reference.path, "referenced workflow path");
      assert(path.startsWith(`${identity.repository}/.github/workflows/`));
      assert(path.endsWith(`@${identity.sourceRevision}`));
      const sha = gitSha(reference.sha, "referenced workflow revision");
      assert.equal(sha, identity.sourceRevision, "cross-source nested workflow refused");
      return { path, sha, ref: jsonText(reference.ref, "referenced workflow ref") };
    },
  );
  return references.sort((a, b) => a.path.localeCompare(b.path));
}

export function qualifiedPlanFromUnknown(value: unknown): QualifiedSourcePlan {
  const plan = jsonRecord(value, "qualified source plan");
  assert.equal(plan.schema, "vize.qualified-source-plan");
  assert.equal(plan.version, 1);
  const identity = qualifiedIdentityFromUnknown(plan.identity);
  assert.equal(
    identity.workflowSha,
    identity.sourceRevision,
    "foreign qualification driver refused",
  );
  const requiredJobs = jobPlans(plan.requiredJobs, "required source job");
  assert(requiredJobs.length > 0, "full source closure must not be empty");
  const skippedJobs = jobPlans(plan.skippedJobs, "explicitly inapplicable job");
  const afterBoundaryJobs = jobPlans(plan.afterBoundaryJobs, "post-boundary job");
  const afterBoundarySkippedJobs = inapplicableConsumers(plan.afterBoundarySkippedJobs, identity);
  assert(
    identity.event !== "merge_group" || afterBoundarySkippedJobs.length === 0,
    "retirement queue consumers must all remain applicable to the required report boundary",
  );
  const producerJobName = jsonText(plan.producerJobName, "source producer job");
  const allJobs = [
    ...requiredJobs,
    ...skippedJobs,
    ...afterBoundaryJobs,
    ...afterBoundarySkippedJobs,
  ];
  const allNames = [...allJobs.map((job) => job.name), producerJobName];
  assert.equal(new Set(allNames).size, allNames.length, "overlapping source job roles");
  assert.equal(
    new Set(allJobs.map((job) => JSON.stringify([job.callPath, job.matrix]))).size,
    allJobs.length,
    "duplicate source execution matrix cell",
  );
  const referencedWorkflows = workflowReferences(plan.referencedWorkflows, identity);
  const afterBoundaryWorkflows = workflowReferences(plan.afterBoundaryWorkflows, identity);
  const allReferences = [...referencedWorkflows, ...afterBoundaryWorkflows];
  assert.equal(
    new Set(allReferences.map((reference) => reference.path)).size,
    allReferences.length,
    "duplicate referenced workflow",
  );
  const scope = deletionSourceScopeFromUnknown(plan.scope);
  assert.equal(scope.tier, "T1");
  assert.equal(scope.sourceRevision, identity.sourceRevision);
  assert.equal(scope.runId, identity.runId);
  assert.equal(scope.runAttempt, identity.runAttempt);
  return {
    schema: "vize.qualified-source-plan",
    version: 1,
    identity,
    closureSha256: digest(plan.closureSha256, "source workflow closure digest"),
    producerJobName,
    requiredJobs,
    skippedJobs,
    afterBoundaryJobs,
    afterBoundarySkippedJobs,
    referencedWorkflows,
    afterBoundaryWorkflows,
    scope,
  };
}

export function qualifiedPlanDigest(value: unknown): string {
  return sha256(JSON.stringify(qualifiedPlanFromUnknown(value)));
}

export function qualifiedReceiptFromUnknown(value: unknown): QualifiedSourceReceipt {
  const receipt = jsonRecord(value, "qualified source receipt");
  assert.equal(receipt.schema, "vize.qualified-source-receipt");
  assert.equal(receipt.version, 1);
  assert.equal(receipt.state, "unqualified", "a receipt cannot declare itself qualified");
  const sourceJobs = jsonArray(receipt.sourceJobs, "receipt source jobs").map((value) => {
    const job = jsonRecord(value, "receipt source job");
    return {
      id: positiveInteger(job.id, "receipt source job ID"),
      name: jsonText(job.name, "receipt source job name"),
    };
  });
  assert.equal(new Set(sourceJobs.map((job) => job.id)).size, sourceJobs.length);
  assert.equal(new Set(sourceJobs.map((job) => job.name)).size, sourceJobs.length);
  return {
    schema: "vize.qualified-source-receipt",
    version: 1,
    state: "unqualified",
    identity: qualifiedIdentityFromUnknown(receipt.identity),
    planSha256: digest(receipt.planSha256, "receipt source plan digest"),
    producerJobId: positiveInteger(receipt.producerJobId, "source producer job ID"),
    producerJobName: jsonText(receipt.producerJobName, "source producer job name"),
    sourceJobs,
  };
}
