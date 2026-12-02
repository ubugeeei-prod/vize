import { deletionProducts } from "../../differential/deletion-readiness.mjs";
import {
  qualifiedPlanDigest,
  type QualifiedJobPlan,
  type QualifiedSourceIdentity,
  type QualifiedSourcePlan,
  type QualifiedSourceReceipt,
} from "../../differential/qualified-source-schema.ts";

const source = "1".repeat(40);
const tree = "2".repeat(40);
const digest = "a".repeat(64);

const jobPlan = (name: string, ...callPath: string[]): QualifiedJobPlan => ({
  name,
  callPath,
  matrix: {},
});

export function qualifiedSourceFixture() {
  const identity: QualifiedSourceIdentity = {
    repository: "owner/vize",
    sourceRevision: source,
    sourceTree: tree,
    workflowPath: ".github/workflows/check.yml",
    workflowRef: "owner/vize/.github/workflows/check.yml@refs/heads/gh-readonly-queue/main/pr-1",
    workflowSha: source,
    event: "merge_group",
    runId: 42,
    runAttempt: 1,
  };
  const plan: QualifiedSourcePlan = {
    schema: "vize.qualified-source-plan",
    version: 1,
    identity,
    closureSha256: digest,
    producerJobName: "qualified-source",
    requiredJobs: [
      jobPlan("check-js", "check-js"),
      jobPlan(
        "Full qualification / full-source-cli / cli",
        "full-qualification",
        "full-source-cli",
        "cli",
      ),
      jobPlan(
        "PR source checks / Affected tooling CLI / cli",
        "pr-source-checks",
        "affected-tooling-cli",
        "cli",
      ),
      jobPlan("Full qualification / Tooling (1)", "full-qualification", "test-scripts"),
      jobPlan("Full qualification / Tooling (2)", "full-qualification", "test-scripts"),
    ],
    skippedJobs: [jobPlan("cargo-semver-checks (${{ matrix.crate }})", "semver-checks")],
    afterBoundaryJobs: [
      jobPlan("Level audit / deletion-readiness", "deletion-audit", "deletion-readiness"),
      jobPlan("legacy-deletion-guard", "legacy-deletion-guard"),
      jobPlan("test-report", "test-report"),
    ],
    afterBoundarySkippedJobs: [],
    afterBoundaryWorkflows: [],
    referencedWorkflows: [
      {
        path: `owner/vize/.github/workflows/full-source-cli.yml@${source}`,
        sha: source,
        ref: "refs/heads/gh-readonly-queue/main/pr-1",
      },
    ],
    scope: {
      schema: "vize.deletion-source-scope",
      version: 1,
      sourceRevision: source,
      tier: "T1",
      runId: 42,
      runAttempt: 1,
      packs: deletionProducts.map((product) => ({
        product,
        pack: "source",
        manifestSha256: digest,
        casePlanSha256: digest,
        coordinates: [
          JSON.stringify([`${product}/valid`, "api"]),
          JSON.stringify([`${product}/error`, "api"]),
        ].sort(),
      })),
    },
  };
  plan.requiredJobs[3]!.matrix = { index: 0, total: 2 };
  plan.requiredJobs[4]!.matrix = { index: 1, total: 2 };
  const sourceJobs = plan.requiredJobs.map(({ name }, index) => ({ id: index + 1, name }));
  const receipt: QualifiedSourceReceipt = {
    schema: "vize.qualified-source-receipt",
    version: 1,
    state: "unqualified",
    identity,
    planSha256: qualifiedPlanDigest(plan),
    producerJobId: 100,
    producerJobName: plan.producerJobName,
    sourceJobs,
  };
  const apiJob = (id: number, name: string): Record<string, unknown> => ({
    id,
    name,
    run_id: 42,
    run_attempt: 1,
    head_sha: source,
    workflow_name: `Check full @ ${source}`,
    status: "completed",
    conclusion: "success",
    started_at: "2026-12-02T00:00:00Z",
    completed_at: "2026-12-02T00:01:00Z",
  });
  const jobs = [
    ...sourceJobs.map(({ id, name }) => apiJob(id, name)),
    {
      ...apiJob(100, plan.producerJobName),
      started_at: "2026-12-02T00:02:00Z",
      completed_at: "2026-12-02T00:03:00Z",
    },
    { ...apiJob(101, plan.skippedJobs[0]!.name), conclusion: "skipped" },
    {
      ...apiJob(102, plan.afterBoundaryJobs[0]!.name),
      status: "in_progress",
      conclusion: null,
      started_at: "2026-12-02T00:04:00Z",
      completed_at: null,
    },
  ];
  return {
    plan,
    receipt,
    expectation: { ...identity, planSha256: qualifiedPlanDigest(plan), closureSha256: digest },
    run: {
      id: 42,
      run_attempt: 1,
      head_sha: source,
      path: identity.workflowPath,
      event: String(identity.event),
      head_branch: "gh-readonly-queue/main/pr-1",
      repository: { full_name: identity.repository },
      head_repository: { full_name: identity.repository },
      head_commit: { id: source, tree_id: tree },
      referenced_workflows: structuredClone(plan.referencedWorkflows),
      status: "in_progress",
      conclusion: null as string | null,
      // Real REST values vary with run-name. They are not workflow identities.
      name: `Check full @ ${source}`,
    },
    jobs: { total_count: jobs.length, jobs },
    commit: { sha: source, tree: { sha: tree } },
  };
}
