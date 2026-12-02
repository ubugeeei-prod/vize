import assert from "node:assert/strict";
import { test } from "node:test";
import { jsonRecord } from "../differential/deletion-evidence-schema.ts";
import { qualifiedPlanDigest } from "../differential/qualified-source-schema.ts";
import { qualifiedSourceFixture as fixture } from "./support/qualified-source.ts";
import { verifyQualifiedProducer } from "../differential/qualified-source.ts";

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
  assert.equal(verifyQualifiedProducer(input).ready, false);
  const audit = input.jobs.jobs[7]!;
  audit.status = "completed";
  audit.conclusion = "success";
  audit.completed_at = "2026-12-02T00:05:00Z";
  input.plan.afterBoundaryJobs.slice(1).forEach(({ name }, index) => {
    input.jobs.jobs.push({
      ...audit,
      id: 103 + index,
      name,
      started_at: `2026-12-02T00:0${6 + index * 2}:00Z`,
      completed_at: `2026-12-02T00:0${7 + index * 2}:00Z`,
    });
  });
  input.jobs.total_count = input.jobs.jobs.length;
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
