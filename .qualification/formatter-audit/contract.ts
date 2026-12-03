/** Strict immutable request contract. Parse unknown JSON before any effect.
 * Terminal artifact identities are future caller-reviewed input, never invented
 * here. This authenticates authority/custody, not statistical/product success. */
import assert from "node:assert/strict";
import { SOURCES } from "../registration/prepare-registration.ts";

export const AUDIT_CAMPAIGN = Object.freeze({
  repository: "ubugeeei-prod/vize",
  repositoryId: 1123610216,
  runId: 47007638253,
  attempt: 1,
  workflowId: 398335757,
  headSha: "85ee3033428e1b1e46d7708f28fe2ce9712ffdc0",
  workflowPath: ".github/workflows/pr-performance-observation.yml",
});
export const AUDIT_REQUIRED_ARTIFACTS = [
  "formatter-normal-base",
  "formatter-normal-F4",
  "formatter-normal-F5",
  "formatter-inputs",
  "formatter-global-registration",
  "formatter-preB-plan-F4",
  "formatter-preB-plan-F5",
  "formatter-raw-F4",
  "formatter-raw-F5",
  "formatter-family16-assessment",
  "formatter-linux-synthetic-controls",
] as const;
export const AUDIT_COHORT_ARTIFACTS = ["formatter-cohort-F4", "formatter-cohort-F5"] as const;
export type AuditArtifactName =
  | (typeof AUDIT_REQUIRED_ARTIFACTS)[number]
  | (typeof AUDIT_COHORT_ARTIFACTS)[number];
export type AuditConclusion =
  | "success"
  | "failure"
  | "cancelled"
  | "timed_out"
  | "action_required"
  | "neutral"
  | "skipped"
  | "stale"
  | "startup_failure";
export interface AuditArtifactBinding {
  id: number;
  name: AuditArtifactName;
  bytes: number;
  sha256: string;
  expired: false;
  runId: 47007638253;
  runAttempt: 1;
  headSha: typeof AUDIT_CAMPAIGN.headSha;
}
export interface AuditContract {
  schema: "vize.formatter-retained-raw-audit";
  version: 1;
  repository: typeof AUDIT_CAMPAIGN.repository;
  run: {
    id: 47007638253;
    attempt: 1;
    workflowId: 398335757;
    headSha: typeof AUDIT_CAMPAIGN.headSha;
    status: "completed";
    conclusion: AuditConclusion;
  };
  sources: typeof SOURCES;
  artifacts: AuditArtifactBinding[];
  limits: {
    workMinutes: 25;
    jobMinutes: 30;
    archiveReserveMinutes: 5;
    maximumZipBytes: number;
    oneNativeElfBytes: number;
    protocolAllowanceBytes: 67108864;
  };
}
const NAMES: readonly string[] = [...AUDIT_REQUIRED_ARTIFACTS, ...AUDIT_COHORT_ARTIFACTS];
const CONCLUSIONS: readonly string[] = [
  "success",
  "failure",
  "cancelled",
  "timed_out",
  "action_required",
  "neutral",
  "skipped",
  "stale",
  "startup_failure",
];
function object(value: unknown, label: string): asserts value is Record<string, unknown> {
  assert(
    value !== null && typeof value === "object" && !Array.isArray(value),
    `${label}: object required`,
  );
  assert(
    Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null,
    `${label}: plain JSON object required`,
  );
}
function fields(
  value: unknown,
  names: readonly string[],
  label: string,
): asserts value is Record<string, unknown> {
  object(value, label);
  assert.deepEqual(
    Object.keys(value).sort(),
    [...names].sort(),
    `${label}: missing/unknown fields`,
  );
}
function positive(value: unknown, label: string): asserts value is number {
  assert(
    typeof value === "number" && Number.isSafeInteger(value) && value > 0,
    `${label}: positive safe integer required`,
  );
}
function hash(value: unknown): asserts value is string {
  assert(
    typeof value === "string" && /^[a-f0-9]{64}$/u.test(value),
    "exact lowercase SHA256 required",
  );
}
function dense(value: unknown, label: string): asserts value is unknown[] {
  assert(Array.isArray(value), `${label}: array required`);
  for (let i = 0; i < value.length; i++) assert(Object.hasOwn(value, i), `${label}: sparse array`);
}
export function assertAuditArtifactBinding(value: unknown): asserts value is AuditArtifactBinding {
  fields(
    value,
    ["id", "name", "bytes", "sha256", "expired", "runId", "runAttempt", "headSha"],
    "artifact binding",
  );
  positive(value.id, "artifact ID");
  positive(value.bytes, "original ZIP bytes");
  hash(value.sha256);
  assert(
    typeof value.name === "string" && NAMES.includes(value.name),
    "unknown original artifact name",
  );
  assert.equal(value.expired, false);
  assert.equal(value.runId, AUDIT_CAMPAIGN.runId);
  assert.equal(value.runAttempt, AUDIT_CAMPAIGN.attempt);
  assert.equal(value.headSha, AUDIT_CAMPAIGN.headSha);
}
function assertContract(value: unknown): asserts value is AuditContract {
  fields(
    value,
    ["schema", "version", "repository", "run", "sources", "artifacts", "limits"],
    "audit contract",
  );
  assert.equal(value.schema, "vize.formatter-retained-raw-audit");
  assert.equal(value.version, 1);
  assert.equal(value.repository, AUDIT_CAMPAIGN.repository);
  fields(
    value.run,
    ["id", "attempt", "workflowId", "headSha", "status", "conclusion"],
    "terminal run binding",
  );
  assert.equal(value.run.id, AUDIT_CAMPAIGN.runId);
  assert.equal(value.run.attempt, AUDIT_CAMPAIGN.attempt);
  assert.equal(value.run.workflowId, AUDIT_CAMPAIGN.workflowId);
  assert.equal(value.run.headSha, AUDIT_CAMPAIGN.headSha);
  assert.equal(value.run.status, "completed");
  assert(
    typeof value.run.conclusion === "string" && CONCLUSIONS.includes(value.run.conclusion),
    "known terminal conclusion required",
  );
  assert.deepEqual(value.sources, SOURCES, "all three exact source/tree pins required");
  dense(value.artifacts, "original artifacts");
  const names = new Set<string>(),
    ids = new Set<number>();
  for (const row of value.artifacts) {
    assertAuditArtifactBinding(row);
    assert(!names.has(row.name) && !ids.has(row.id), "duplicate original artifact name/ID");
    names.add(row.name);
    ids.add(row.id);
  }
  for (const name of AUDIT_REQUIRED_ARTIFACTS)
    assert(names.has(name), `missing original artifact: ${name}`);
  if (value.run.conclusion === "success")
    for (const name of AUDIT_COHORT_ARTIFACTS)
      assert(names.has(name), `successful run missing cohort: ${name}`);
  fields(
    value.limits,
    [
      "workMinutes",
      "jobMinutes",
      "archiveReserveMinutes",
      "maximumZipBytes",
      "oneNativeElfBytes",
      "protocolAllowanceBytes",
    ],
    "fixed audit limits",
  );
  assert.equal(value.limits.workMinutes, 25);
  assert.equal(value.limits.jobMinutes, 30);
  assert.equal(value.limits.archiveReserveMinutes, 5);
  assert.equal(value.limits.protocolAllowanceBytes, 64 * 1024 * 1024);
  positive(value.limits.maximumZipBytes, "maximum original ZIP");
  positive(value.limits.oneNativeElfBytes, "one actual native ELF");
  let maximum = 0;
  for (const row of value.artifacts) {
    assertAuditArtifactBinding(row);
    maximum = Math.max(maximum, row.bytes);
  }
  assert.equal(
    value.limits.maximumZipBytes,
    maximum,
    "storage ZIP bound must equal actual maximum registered bytes",
  );
  assert(
    Number.isSafeInteger(
      value.limits.maximumZipBytes +
        value.limits.oneNativeElfBytes +
        value.limits.protocolAllowanceBytes,
    ),
    "managed storage bound overflow",
  );
}
export function parseAuditContract(value: unknown): AuditContract {
  assertContract(value);
  return value;
}
export function auditManagedStorageBytes(contract: AuditContract): number {
  const checked = parseAuditContract(contract);
  return (
    checked.limits.maximumZipBytes +
    checked.limits.oneNativeElfBytes +
    checked.limits.protocolAllowanceBytes
  );
}
export const officialRunUrl = () =>
  `https://api.github.com/repos/${AUDIT_CAMPAIGN.repository}/actions/runs/${AUDIT_CAMPAIGN.runId}`;
export const officialArtifactListUrl = () => `${officialRunUrl()}/artifacts?per_page=100`;
export const officialJobsUrl = () => `${officialRunUrl()}/jobs?per_page=100`;
export const officialArtifactUrl = (id: number) =>
  `https://api.github.com/repos/${AUDIT_CAMPAIGN.repository}/actions/artifacts/${id}`;
export interface AuthenticatedAuditEvidence {
  run: Record<string, unknown>;
  artifactList: Record<string, unknown>;
  jobs: { total_count: 8; jobs: AuditOfficialJob[] };
  artifacts: AuditArtifactBinding[];
  authority: { repository: string; runUrl: string; artifactsUrl: string };
}
export const AUDIT_JOB_NAMES = [
  "inputs-and-controls",
  `build-normal (base, ${SOURCES.base.sha})`,
  `build-normal (F4, ${SOURCES.F4.sha})`,
  `build-normal (F5, ${SOURCES.F5.sha})`,
  "register",
  "measure (F4)",
  "measure (F5)",
  "analyze",
] as const;
export interface AuditOfficialStep extends Record<string, unknown> {
  name: string;
  number: number;
  status: "completed";
  conclusion: AuditConclusion;
  started_at: string | null;
  completed_at: string | null;
}
export interface AuditOfficialJob extends Record<string, unknown> {
  id: number;
  name: string;
  run_id: 47007638253;
  run_attempt: 1;
  head_sha: typeof AUDIT_CAMPAIGN.headSha;
  status: "completed";
  conclusion: AuditConclusion;
  started_at: string | null;
  completed_at: string | null;
  steps: AuditOfficialStep[];
}
function timestamp(value: unknown, nullable: boolean): asserts value is string | null {
  if (nullable && value === null) return;
  assert(
    typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/u.test(value),
    "official UTC timestamp required",
  );
  assert(Number.isFinite(Date.parse(value)), "invalid official timestamp");
  assert.equal(
    new Date(value).toISOString().replace(".000Z", "Z"),
    value.replace(".000Z", "Z"),
    "noncanonical official timestamp",
  );
}
function assertOfficialJobs(
  value: unknown,
  contract: AuditContract,
): asserts value is { total_count: 8; jobs: AuditOfficialJob[] } {
  fields(value, ["total_count", "jobs"], "official jobs");
  assert.equal(value.total_count, 8);
  dense(value.jobs, "official jobs");
  assert.equal(value.jobs.length, 8);
  const ids = new Set<number>(),
    names = new Set<string>();
  for (const job of value.jobs) {
    object(job, "official job");
    positive(job.id, "official job ID");
    assert(
      typeof job.name === "string" &&
        AUDIT_JOB_NAMES.some((name) => name === job.name) &&
        !names.has(job.name) &&
        !ids.has(job.id),
      "unknown/duplicate original job",
    );
    ids.add(job.id);
    names.add(job.name);
    assert.equal(job.run_id, contract.run.id);
    assert.equal(job.run_attempt, contract.run.attempt);
    assert.equal(job.head_sha, contract.run.headSha);
    assert.equal(job.status, "completed");
    assert(typeof job.conclusion === "string" && CONCLUSIONS.includes(job.conclusion));
    if (contract.run.conclusion === "success") assert.equal(job.conclusion, "success");
    assert.equal(job.run_url, officialRunUrl());
    assert.equal(
      job.url,
      `https://api.github.com/repos/${contract.repository}/actions/jobs/${job.id}`,
    );
    assert.equal(
      job.html_url,
      `https://github.com/${contract.repository}/actions/runs/${contract.run.id}/job/${job.id}`,
    );
    timestamp(job.started_at, job.conclusion === "skipped");
    timestamp(job.completed_at, job.conclusion === "skipped");
    if (typeof job.started_at === "string" && typeof job.completed_at === "string")
      assert(Date.parse(job.started_at) <= Date.parse(job.completed_at));
    dense(job.steps, "official job steps");
    const numbers = new Set<number>();
    for (const step of job.steps) {
      object(step, "official step");
      positive(step.number, "original step number");
      assert(!numbers.has(step.number), "duplicate original step number");
      numbers.add(step.number);
      assert(typeof step.name === "string" && step.name.length > 0 && !step.name.includes("\0"));
      assert.equal(step.status, "completed");
      assert(typeof step.conclusion === "string" && CONCLUSIONS.includes(step.conclusion));
      timestamp(step.started_at, step.conclusion === "skipped");
      timestamp(step.completed_at, step.conclusion === "skipped");
      if (typeof step.started_at === "string" && typeof step.completed_at === "string")
        assert(Date.parse(step.started_at) <= Date.parse(step.completed_at));
    }
    assert(
      job.conclusion === "skipped" || job.steps.length > 0,
      "non-skipped original job requires its complete steps",
    );
  }
}
/** Official responses may contain unrelated GitHub fields; retain them intact.
 * Every field used for authority, identity, expiry, size or digest is guarded
 * before downstream effects. Unknown contract fields are always rejected. */
export function authenticateRunAndArtifacts(
  fetched: unknown,
  contract: AuditContract,
): AuthenticatedAuditEvidence {
  const checked = parseAuditContract(contract);
  fields(fetched, ["run", "artifacts", "jobs"], "official metadata bundle");
  object(fetched.run, "official run");
  const run = fetched.run;
  assert.equal(run.id, checked.run.id);
  assert.equal(run.run_attempt, checked.run.attempt);
  assert.equal(run.workflow_id, checked.run.workflowId);
  assert.equal(run.head_sha, checked.run.headSha);
  assert.equal(run.status, "completed");
  assert.equal(run.conclusion, checked.run.conclusion);
  assert.equal(run.event, "workflow_dispatch");
  assert.equal(run.path, AUDIT_CAMPAIGN.workflowPath);
  assert.equal(run.url, officialRunUrl());
  assert.equal(run.artifacts_url, `${officialRunUrl()}/artifacts`);
  assert.equal(
    run.html_url,
    `https://github.com/${checked.repository}/actions/runs/${checked.run.id}`,
  );
  assert.equal(
    run.workflow_url,
    `https://api.github.com/repos/${checked.repository}/actions/workflows/${checked.run.workflowId}`,
  );
  for (const field of ["repository", "head_repository"] as const) {
    object(run[field], `official ${field}`);
    assert.equal(run[field].id, AUDIT_CAMPAIGN.repositoryId);
    assert.equal(run[field].full_name, checked.repository);
  }
  object(run.head_commit, "official head commit");
  assert.equal(run.head_commit.id, checked.run.headSha);
  fields(fetched.artifacts, ["total_count", "artifacts"], "official artifact list");
  const list = fetched.artifacts;
  dense(list.artifacts, "official artifacts");
  assert.equal(list.total_count, checked.artifacts.length);
  assert.equal(list.artifacts.length, checked.artifacts.length);
  const seen = new Set<number>();
  for (const raw of list.artifacts) {
    object(raw, "official artifact");
    positive(raw.id, "official artifact ID");
    const binding = checked.artifacts.find((row) => row.id === raw.id);
    assert(binding && !seen.has(raw.id), "unknown/duplicate official artifact");
    seen.add(raw.id);
    assert.equal(raw.name, binding.name);
    assert.equal(raw.expired, false);
    assert.equal(raw.size_in_bytes, binding.bytes);
    assert.equal(raw.digest, `sha256:${binding.sha256}`);
    assert.equal(raw.url, officialArtifactUrl(binding.id));
    assert.equal(raw.archive_download_url, `${officialArtifactUrl(binding.id)}/zip`);
    object(raw.workflow_run, "artifact run custody");
    assert.equal(raw.workflow_run.id, checked.run.id);
    assert.equal(raw.workflow_run.head_sha, checked.run.headSha);
    assert.equal(raw.workflow_run.repository_id, AUDIT_CAMPAIGN.repositoryId);
    assert.equal(raw.workflow_run.head_repository_id, AUDIT_CAMPAIGN.repositoryId);
  }
  assert.equal(seen.size, checked.artifacts.length);
  assertOfficialJobs(fetched.jobs, checked);
  return {
    run,
    artifactList: list,
    jobs: fetched.jobs,
    artifacts: checked.artifacts,
    authority: {
      repository: checked.repository,
      runUrl: officialRunUrl(),
      artifactsUrl: officialArtifactListUrl(),
    },
  };
}
