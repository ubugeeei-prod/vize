// The callable audit authenticates completed source work, then applies the same
// product/stability gates. Source qualification alone never authorizes deletion.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkpointFromUnknown,
  jsonArray,
  jsonRecord,
  jsonText,
  positiveInteger,
} from "../../../../tests/differential/deletion-evidence-schema.ts";
import { readBundles } from "../../../../tests/differential/bundle.ts";
import {
  loadDeletionSnapshot,
  verifyDeletionSourceRun,
} from "../../../../tests/differential/deletion-evidence.ts";
import { observedSourcePacks } from "../../../../tests/differential/deletion-source-scope.ts";
import { assessDeletionReadiness } from "../../../../tests/differential/deletion-readiness.mjs";
import { deletionReadinessAdapters } from "../../../../tests/differential/deletion-readiness-adapters.ts";
import {
  authenticateQualifiedProducer,
  fetchQualifiedSourceApi,
} from "../../../../tests/differential/qualified-source-api.ts";
import { writeQualifiedT1Checkpoint } from "../../../../tests/differential/qualified-t1-checkpoint.ts";
import { qualifiedExpectationFromEnvironment } from "./qualified-source-run.ts";
import { sha256 } from "../../../../tests/differential/sha256.ts";

const read = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"));

export function auditQualifiedSource(root: string, t1: string, evidence: string): void {
  const expectation = qualifiedExpectationFromEnvironment();
  const mode = process.env.QUALIFIED_AUDIT_MODE;
  assert(
    (mode === "queue-candidate" && expectation.event === "merge_group") ||
      (mode === "independent-source" && expectation.event === "workflow_dispatch"),
    "callable audit requires an explicit queue candidate or opted-in independent source",
  );
  const plan = read(join(root, "qualified-source-plan.json"));
  const receipt = read(join(root, "qualified-source-receipt.json"));
  const assessment = authenticateQualifiedProducer({ plan, receipt, expectation });
  assert(assessment.ready && assessment.scope, assessment.blockers.join("\n"));
  const scope = assessment.scope;
  const checkpointDir = resolve(process.env.RUNNER_TEMP!, "qualified-source-checkpoint");
  const written = writeQualifiedT1Checkpoint({
    plan,
    receipt,
    expectation,
    entries: readBundles([t1]),
    repoRoot: process.cwd(),
    out: checkpointDir,
  });
  const sourceCandidate = loadDeletionSnapshot(written.snapshot, checkpointDir);
  const sourceRun = written.sourceRun;

  const historyPath = join(evidence, "history.json");
  const history = existsSync(historyPath)
    ? jsonRecord(read(historyPath), "deletion evidence history")
    : null;
  if (history) {
    assert.equal(history.schema, "vize.deletion-readiness.history");
    assert.equal(history.version, 1);
  }
  const priorCandidate =
    history && history.candidate !== undefined && history.candidate !== null
      ? loadDeletionSnapshot(history.candidate, evidence)
      : null;
  if (priorCandidate) {
    assert.equal(
      priorCandidate.sourceRevision,
      expectation.sourceRevision,
      "T2 candidate source differs",
    );
    assert.equal(
      priorCandidate.policySha256,
      sourceCandidate.policySha256,
      "candidate policy differs",
    );
    assert.equal(
      priorCandidate.registrySha256,
      sourceCandidate.registrySha256,
      "candidate registry differs",
    );
    if (priorCandidate.tiers.T1) {
      assert.equal(
        priorCandidate.runs.T1,
        expectation.runId,
        "another T1 producer cannot be blended",
      );
      assert.equal(
        priorCandidate.runAttempts.T1,
        expectation.runAttempt,
        "another T1 attempt cannot be blended",
      );
      assert.deepEqual(
        observedSourcePacks(priorCandidate, "T1"),
        scope.packs,
        "another T1 catalog cannot be blended",
      );
      const rawCandidate = checkpointFromUnknown(history!.candidate);
      assert("bundleInventory" in rawCandidate, "qualified T1 requires original bundle inventory");
      assert.deepEqual(
        rawCandidate.bundleInventory.filter((item) => item.tier === "T1"),
        written.snapshot.bundleInventory,
        "original T1 bundle bytes differ",
      );
    }
  }
  const candidate = {
    ...sourceCandidate,
    tiers: { ...priorCandidate?.tiers, T1: sourceCandidate.tiers.T1 },
    runs: { ...priorCandidate?.runs, T1: sourceCandidate.runs.T1 },
    runAttempts: { ...priorCandidate?.runAttempts, T1: sourceCandidate.runAttempts.T1 },
  };
  const rawObservations = history ? jsonArray(history.observations, "original T2 history") : [];
  const observations = rawObservations.map((snapshot) => loadDeletionSnapshot(snapshot, evidence));
  const policyBytes = readFileSync("docs/davinci/plan/deletion-readiness-policy.json");
  const registryBytes = readFileSync("tests/_fixtures/vue-ecosystem-fixtures.json");
  const policy: unknown = JSON.parse(policyBytes.toString("utf8"));
  const registry: unknown = JSON.parse(registryBytes.toString("utf8"));
  const projectIds = jsonArray(
    jsonRecord(registry, "source project registry").projects,
    "source projects",
  ).map((project) => {
    const id = jsonText(jsonRecord(project, "source project").id, "source project ID");
    assert(id.length > 0 && !/[\r\n]/.test(id), "source project ID must not be empty");
    return id;
  });
  const runCache = new Map<number, unknown>();
  const result = assessDeletionReadiness({
    policy,
    projectIds,
    candidate,
    history: observations,
    headSha: expectation.sourceRevision,
    today: new Date().toISOString().slice(0, 10),
    policySha256: sha256(policyBytes),
    registrySha256: sha256(registryBytes),
    adapters: deletionReadinessAdapters,
    verifyRun(
      runId: number,
      tier: string,
      revision: string,
      day: string,
      attempt: number,
      scheduledOnly: boolean,
    ) {
      if (tier === "T1")
        return (
          runId === expectation.runId &&
          attempt === expectation.runAttempt &&
          revision === expectation.sourceRevision &&
          !scheduledOnly &&
          typeof sourceRun.created_at === "string" &&
          sourceRun.created_at.slice(0, 10) === day
        );
      if (tier !== "T2") return false;
      if (!runCache.has(runId)) {
        const rawRun: unknown = JSON.parse(
          execFileSync("gh", ["api", `repos/${expectation.repository}/actions/runs/${runId}`], {
            encoding: "utf8",
            stdio: ["ignore", "pipe", "pipe"],
          }),
        );
        runCache.set(runId, rawRun);
      }
      return verifyDeletionSourceRun(runCache.get(runId), {
        id: runId,
        tier,
        sourceRevision: revision,
        day,
        runAttempt: attempt,
        scheduledOnly,
      });
    },
    verifySourceScope(
      snapshot: {
        sourceRevision: string;
        runs: Partial<Record<string, number>>;
        runAttempts: Partial<Record<string, number>>;
      },
      tier: string,
    ) {
      assert.equal(tier, "T1", "T2 canonical source authority is not registered by a T1 producer");
      assert.equal(snapshot.sourceRevision, scope.sourceRevision);
      assert.equal(snapshot.runs.T1, scope.runId);
      assert.equal(snapshot.runAttempts.T1, scope.runAttempt);
      return scope;
    },
  });
  for (const blocker of result.blockers)
    process.stderr.write(`deletion blocked [${blocker.code}]: ${blocker.detail}\n`);
  assert(result.ready, "all original product, T2 source-scope and stability gates must pass");
  // The job is still unqualified here; the guard must observe its real terminal success.
  const live = fetchQualifiedSourceApi(expectation);
  const matches = live.jobs.jobs
    .map((job) => jsonRecord(job, "audit API job"))
    .filter((job) => job.name === "level-deletion-audit / deletion-readiness");
  assert.equal(matches.length, 1, "exact callable audit job is required");
  const audit = matches[0]!;
  assert.equal(audit.run_id, expectation.runId);
  assert.equal(audit.run_attempt, expectation.runAttempt);
  assert.equal(audit.head_sha, expectation.sourceRevision);
  assert.equal(audit.status, "in_progress");
  assert.equal(audit.conclusion, null);
  const jobId = positiveInteger(audit.id, "actual audit API job ID");
  const out = {
    schema: "vize.level-audit-receipt",
    version: 1,
    sourceRevision: expectation.sourceRevision,
    sourceTree: expectation.sourceTree,
    runId: expectation.runId,
    runAttempt: expectation.runAttempt,
    jobId: Number(jobId),
    planSha256: expectation.planSha256,
  };
  writeFileSync(
    join(process.env.RUNNER_TEMP!, "level-audit-receipt.json"),
    JSON.stringify(out) + "\n",
  );
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `audit-job-id=${jobId}\naudit-plan-sha256=${expectation.planSha256}\n`,
    );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert(process.env.RUNNER_TEMP, "runner temporary directory is required");
  if (process.argv.length > 2) throw new Error("Unexpected callable audit arguments");
  auditQualifiedSource(
    resolve(process.env.RUNNER_TEMP, "qualified-source"),
    resolve(process.env.RUNNER_TEMP, "qualified-source-t1"),
    resolve(process.env.RUNNER_TEMP, "davinci-deletion-evidence"),
  );
}
