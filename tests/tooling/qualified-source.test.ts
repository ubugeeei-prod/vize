import assert from "node:assert/strict";
import { test } from "node:test";
import { jsonRecord } from "../differential/deletion-evidence-schema.ts";
import { deletionProducts } from "../differential/deletion-readiness.mjs";
import {
  qualifiedPlanDigest,
  type QualifiedJobPlan,
  type QualifiedSourceIdentity,
  type QualifiedSourcePlan,
  type QualifiedSourceReceipt,
} from "../differential/qualified-source-schema.ts";
import { verifyQualifiedProducer } from "../differential/qualified-source.ts";

const source = "1".repeat(40);
const tree = "2".repeat(40);
const digest = "a".repeat(64);

const jobPlan = (name: string, ...callPath: string[]): QualifiedJobPlan => ({
  name,
  callPath,
  matrix: {},
});

function fixture() {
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

test("terminal full producer permits an audit while the real parent stays in progress", () => {
  const input = fixture();
  const result = verifyQualifiedProducer(input);
  assert.equal(result.ready, true, result.blockers.join("\n"));
  assert.deepEqual(result.scope, input.plan.scope);
  assert.equal(input.run.status, "in_progress");
  assert.equal(input.run.conclusion, null);
  assert.equal(result.scope?.packs.flatMap((pack) => pack.coordinates).length, 10);
});

test("completed successful parent is independently accepted without literal API Check names", () => {
  const input = fixture();
  input.run.status = "completed";
  input.run.conclusion = "success";
  assert.equal(verifyQualifiedProducer(input).ready, true);
});

test("queued parent remains nonterminal while completed source producer authorizes the boundary", () => {
  const input = fixture();
  input.run.status = "queued";
  assert.equal(verifyQualifiedProducer(input).ready, true);
  assert.equal(input.run.conclusion, null);
  for (const conclusion of ["failure", "cancelled"]) {
    const failed = fixture();
    failed.run.status = "queued";
    failed.jobs.jobs[5]!.conclusion = conclusion;
    assert.equal(verifyQualifiedProducer(failed).ready, false);
  }
  const missing = fixture();
  missing.run.status = "queued";
  missing.jobs.jobs.splice(5, 1);
  missing.jobs.total_count--;
  assert.equal(verifyQualifiedProducer(missing).ready, false);
});

test("real matrix cells share their owning call path and retain independent coordinates", () => {
  const input = fixture();
  assert.deepEqual(input.plan.requiredJobs[3]!.callPath, input.plan.requiredJobs[4]!.callPath);
  assert.notDeepEqual(input.plan.requiredJobs[3]!.matrix, input.plan.requiredJobs[4]!.matrix);
  assert.equal(verifyQualifiedProducer(input).ready, true);
});

test("queued consumers retain GitHub queue timestamps without claiming execution", () => {
  const input = fixture();
  const queued = input.jobs.jobs[7]!;
  queued.status = "queued";
  queued.started_at = "2026-12-02T00:00:00Z";
  assert.equal(verifyQualifiedProducer(input).ready, true);
  for (const conclusion of ["success", "failure", "cancelled"]) {
    queued.conclusion = conclusion;
    assert.equal(verifyQualifiedProducer(input).ready, false);
  }
  queued.conclusion = null;
  queued.completed_at = "2026-12-02T00:05:00Z";
  assert.equal(verifyQualifiedProducer(input).ready, false);
});

const negatives: [string, (input: ReturnType<typeof fixture>) => void][] = [
  [
    "missing last matrix cell",
    (input) => {
      input.jobs.jobs.splice(4, 1);
      input.jobs.total_count--;
    },
  ],
  [
    "missing repeated callee execution",
    (input) => {
      input.jobs.jobs.splice(2, 1);
      input.jobs.total_count--;
    },
  ],
  [
    "truncated paginated API",
    (input) => {
      input.jobs.jobs.pop();
    },
  ],
  [
    "last cell failure",
    (input) => {
      input.jobs.jobs[4]!.conclusion = "failure";
    },
  ],
  [
    "last cell cancelled",
    (input) => {
      input.jobs.jobs[4]!.conclusion = "cancelled";
    },
  ],
  [
    "last cell skipped",
    (input) => {
      input.jobs.jobs[4]!.conclusion = "skipped";
    },
  ],
  [
    "last cell still running",
    (input) => {
      input.jobs.jobs[4]!.status = "in_progress";
    },
  ],
  [
    "producer fails after upload",
    (input) => {
      input.jobs.jobs[5]!.conclusion = "failure";
    },
  ],
  [
    "producer cancelled after upload",
    (input) => {
      input.jobs.jobs[5]!.conclusion = "cancelled";
    },
  ],
  [
    "producer is not yet terminal",
    (input) => {
      input.jobs.jobs[5]!.status = "in_progress";
    },
  ],
  [
    "parent cancelled",
    (input) => {
      input.run.status = "completed";
      input.run.conclusion = "cancelled";
    },
  ],
  [
    "old original attempt",
    (input) => {
      input.run.run_attempt = 2;
    },
  ],
  [
    "mixed retained cell attempt",
    (input) => {
      input.jobs.jobs[0]!.run_attempt = 2;
    },
  ],
  [
    "cross-run cell",
    (input) => {
      input.jobs.jobs[0]!.run_id = 43;
    },
  ],
  [
    "cross-source cell",
    (input) => {
      input.jobs.jobs[0]!.head_sha = "3".repeat(40);
    },
  ],
  [
    "cross-source run",
    (input) => {
      input.run.head_sha = "3".repeat(40);
    },
  ],
  [
    "cross-source Git tree",
    (input) => {
      input.commit.tree.sha = "3".repeat(40);
    },
  ],
  [
    "cross-source run tree",
    (input) => {
      input.run.head_commit.tree_id = "3".repeat(40);
    },
  ],
  [
    "foreign source repository",
    (input) => {
      input.run.head_repository.full_name = "other/vize";
    },
  ],
  [
    "foreign workflow path",
    (input) => {
      input.run.path = ".github/workflows/driver.yml";
    },
  ],
  [
    "receipt-only workflow ref",
    (input) => {
      input.receipt.identity = {
        ...input.receipt.identity,
        workflowRef: "owner/vize/.github/workflows/check.yml@refs/heads/other",
      };
    },
  ],
  [
    "foreign production driver",
    (input) => {
      input.plan.identity = { ...input.plan.identity, workflowSha: "3".repeat(40) };
    },
  ],
  [
    "PR subset source",
    (input) => {
      input.run.event = "pull_request";
    },
  ],
  [
    "stale workflow closure",
    (input) => {
      input.plan.closureSha256 = "b".repeat(64);
    },
  ],
  [
    "self-shrunk plan and receipt",
    (input) => {
      input.plan.requiredJobs.pop();
      input.receipt.sourceJobs.pop();
      input.receipt.planSha256 = qualifiedPlanDigest(input.plan);
    },
  ],
  [
    "self-shrunk pack catalog",
    (input) => {
      input.plan.scope.packs[0]!.coordinates.pop();
      input.receipt.planSha256 = qualifiedPlanDigest(input.plan);
    },
  ],
  [
    "missing nested source workflow",
    (input) => {
      input.run.referenced_workflows = [];
    },
  ],
  [
    "cross-source nested workflow",
    (input) => {
      input.run.referenced_workflows[0]!.sha = "3".repeat(40);
    },
  ],
  [
    "wrong producer API job ID",
    (input) => {
      input.receipt.producerJobId++;
    },
  ],
  [
    "wrong source API job ID",
    (input) => {
      input.receipt.sourceJobs[0]!.id = 222;
    },
  ],
  [
    "producer races last cell",
    (input) => {
      input.jobs.jobs[5]!.started_at = "2026-12-02T00:00:59Z";
    },
  ],
  [
    "audit races producer completion",
    (input) => {
      input.jobs.jobs[7]!.started_at = "2026-12-02T00:02:59Z";
    },
  ],
  [
    "ambiguous duplicate API name",
    (input) => {
      input.jobs.jobs[1]!.name = input.jobs.jobs[0]!.name;
    },
  ],
  [
    "duplicate execution matrix cell",
    (input) => {
      input.plan.requiredJobs[1]!.callPath = [...input.plan.requiredJobs[0]!.callPath];
    },
  ],
  [
    "unplanned source job",
    (input) => {
      input.jobs.jobs[7]!.name = "unreviewed-source-job";
    },
  ],
];

for (const [name, mutate] of negatives) {
  test(`qualified source refuses ${name}`, () => {
    const input = fixture();
    mutate(input);
    const result = verifyQualifiedProducer(input);
    assert.equal(result.ready, false, name);
    assert(result.blockers.length > 0);
    assert.equal(result.scope, undefined);
  });
}

test("malformed JSON boundaries fail closed without leaking an authority", () => {
  for (const value of [null, false, [], {}, Promise.resolve({})]) {
    const input = fixture();
    const result = verifyQualifiedProducer({ ...input, receipt: value });
    assert.equal(result.ready, false);
    assert.equal(result.scope, undefined);
  }
  const input = fixture();
  const apiJob = jsonRecord(input.jobs.jobs[0], "job");
  delete apiJob.run_attempt;
  assert.equal(verifyQualifiedProducer(input).ready, false);
});

test("matrix coordinates accept only JSON source plans", () => {
  for (const matrix of [
    null,
    [],
    new Date(),
    Promise.resolve({}),
    { value: NaN },
    { fn: () => 0 },
  ]) {
    const input = fixture();
    const plan = {
      ...input.plan,
      requiredJobs: [
        { ...input.plan.requiredJobs[0], matrix },
        ...input.plan.requiredJobs.slice(1),
      ],
    };
    assert.equal(verifyQualifiedProducer({ ...input, plan }).ready, false);
  }
});
