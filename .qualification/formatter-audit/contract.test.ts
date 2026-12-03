/** Synthetic terminal identities only; never campaign metadata or new lotteries. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { SOURCES } from "../registration/prepare-registration.ts";
import {
  AUDIT_CAMPAIGN,
  AUDIT_JOB_NAMES,
  AUDIT_COHORT_ARTIFACTS,
  AUDIT_REQUIRED_ARTIFACTS,
  auditManagedStorageBytes,
  authenticateRunAndArtifacts,
  officialArtifactUrl,
  officialRunUrl,
  parseAuditContract,
  type AuditContract,
} from "./contract.ts";
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
function fixture(): AuditContract {
  const names = [...AUDIT_REQUIRED_ARTIFACTS, ...AUDIT_COHORT_ARTIFACTS];
  return {
    schema: "vize.formatter-retained-raw-audit",
    version: 1,
    repository: AUDIT_CAMPAIGN.repository,
    run: {
      id: 47007638253,
      attempt: 1,
      workflowId: 398335757,
      headSha: AUDIT_CAMPAIGN.headSha,
      status: "completed",
      conclusion: "success",
    },
    sources: structuredClone(SOURCES),
    artifacts: names.map((name, index) => ({
      id: 1000 + index,
      name,
      bytes: 100 + index,
      sha256: hash(`synthetic-${name}`),
      expired: false,
      runId: 47007638253,
      runAttempt: 1,
      headSha: AUDIT_CAMPAIGN.headSha,
    })),
    limits: {
      workMinutes: 25,
      jobMinutes: 30,
      archiveReserveMinutes: 5,
      maximumZipBytes: 100 + names.length - 1,
      oneNativeElfBytes: 123,
      protocolAllowanceBytes: 67108864,
    },
  };
}
function official(contract: AuditContract) {
  const repository = { id: AUDIT_CAMPAIGN.repositoryId, full_name: contract.repository };
  return {
    run: {
      id: contract.run.id,
      run_attempt: 1,
      workflow_id: contract.run.workflowId,
      head_sha: contract.run.headSha,
      status: "completed",
      conclusion: contract.run.conclusion,
      event: "workflow_dispatch",
      path: AUDIT_CAMPAIGN.workflowPath,
      url: officialRunUrl(),
      artifacts_url: `${officialRunUrl()}/artifacts`,
      html_url: `https://github.com/${contract.repository}/actions/runs/${contract.run.id}`,
      workflow_url: `https://api.github.com/repos/${contract.repository}/actions/workflows/${contract.run.workflowId}`,
      repository,
      head_repository: { ...repository },
      head_commit: { id: contract.run.headSha },
      unrelatedOfficialField: { retained: true },
    },
    artifacts: {
      total_count: contract.artifacts.length,
      artifacts: contract.artifacts.map((row) => ({
        id: row.id,
        name: row.name,
        expired: false,
        size_in_bytes: row.bytes,
        digest: `sha256:${row.sha256}`,
        url: officialArtifactUrl(row.id),
        archive_download_url: `${officialArtifactUrl(row.id)}/zip`,
        workflow_run: {
          id: contract.run.id,
          head_sha: contract.run.headSha,
          repository_id: AUDIT_CAMPAIGN.repositoryId,
          head_repository_id: AUDIT_CAMPAIGN.repositoryId,
        },
      })),
    },
    jobs: {
      total_count: 8,
      jobs: AUDIT_JOB_NAMES.map((name, index) => ({
        id: 2000 + index,
        name,
        run_id: contract.run.id,
        run_attempt: 1,
        head_sha: contract.run.headSha,
        status: "completed",
        conclusion: "success",
        run_url: officialRunUrl(),
        url: `https://api.github.com/repos/${contract.repository}/actions/jobs/${2000 + index}`,
        html_url: `https://github.com/${contract.repository}/actions/runs/${contract.run.id}/job/${2000 + index}`,
        started_at: "2026-12-03T00:00:00Z",
        completed_at: "2026-12-03T00:01:00Z",
        steps: [
          {
            name: "synthetic original step",
            number: 1,
            status: "completed",
            conclusion: "success",
            started_at: "2026-12-03T00:00:01Z",
            completed_at: "2026-12-03T00:00:59Z",
          },
        ],
      })),
    },
  };
}
function set(root: unknown, path: readonly (string | number)[], value: unknown, remove = false) {
  let node = root;
  for (const part of path.slice(0, -1)) {
    if (typeof part === "number") {
      assert(Array.isArray(node));
      node = node[part];
    } else {
      assert(node !== null && typeof node === "object" && !Array.isArray(node));
      node = Reflect.get(node, part);
    }
  }
  const leaf = path.at(-1);
  assert(typeof leaf === "string");
  assert(node !== null && typeof node === "object" && !Array.isArray(node));
  if (remove) Reflect.deleteProperty(node, leaf);
  else Reflect.set(node, leaf, value);
}
test("complete unknown contract preserves exact objects/bytes and derives actual managed storage", () => {
  const contract = fixture(),
    bytes = JSON.stringify(contract),
    raw: unknown = contract;
  assert.equal(parseAuditContract(raw), contract);
  assert.equal(JSON.stringify(contract), bytes);
  assert.equal(
    auditManagedStorageBytes(contract),
    contract.limits.maximumZipBytes + contract.limits.oneNativeElfBytes + 67108864,
  );
  const fetched = official(contract),
    before = JSON.stringify(fetched),
    evidence = authenticateRunAndArtifacts(fetched, contract);
  assert.equal(evidence.run, fetched.run);
  assert.equal(evidence.artifactList, fetched.artifacts);
  assert.equal(evidence.artifacts, contract.artifacts);
  assert.equal(JSON.stringify(fetched), before);
});
test("failed terminal runs permit each absent cohort independently, with no partial-family inference", () => {
  for (const absent of [
    [],
    ["formatter-cohort-F4"],
    ["formatter-cohort-F5"],
    [...AUDIT_COHORT_ARTIFACTS],
  ]) {
    const contract = fixture();
    contract.run.conclusion = "failure";
    contract.artifacts = contract.artifacts.filter((row) => !absent.includes(row.name));
    contract.limits.maximumZipBytes = Math.max(...contract.artifacts.map((row) => row.bytes));
    assert.doesNotThrow(() =>
      authenticateRunAndArtifacts(official(contract), parseAuditContract(contract)),
    );
  }
});
test("wrong run/source/digest/size/fields and every missing role reject before marker writes", () => {
  const faults: { path: (string | number)[]; value?: unknown; remove?: boolean }[] = [
    { path: ["extra"], value: true },
    { path: ["run", "id"], value: 1 },
    { path: ["run", "attempt"], value: 2 },
    { path: ["run", "headSha"], value: "f".repeat(40) },
    { path: ["run", "workflowId"], value: 1 },
    { path: ["run", "status"], value: "in_progress" },
    { path: ["repository"], value: "foreign/vize" },
    { path: ["sources", "base", "sha"], value: "f".repeat(40) },
    { path: ["sources", "F4", "tree"], value: "f".repeat(40) },
    { path: ["sources", "F5"], value: null },
    { path: ["artifacts", 0, "id"], value: 0 },
    { path: ["artifacts", 0, "bytes"], value: "100" },
    { path: ["artifacts", 0, "sha256"], value: "A".repeat(64) },
    { path: ["artifacts", 0, "expired"], value: true },
    { path: ["artifacts", 0, "runId"], value: 1 },
    { path: ["artifacts", 0, "headSha"], value: "f".repeat(40) },
    { path: ["artifacts", 0, "runAttempt"], value: 2 },
    { path: ["artifacts", 0, "name"], value: "formatter-assessment" },
    { path: ["artifacts", 0, "extra"], value: 1 },
    { path: ["limits", "workMinutes"], value: 26 },
    { path: ["limits", "jobMinutes"], value: 31 },
    { path: ["limits", "archiveReserveMinutes"], value: 4 },
    { path: ["limits", "maximumZipBytes"], value: 448 * 1024 * 1024 },
    { path: ["limits", "oneNativeElfBytes"], value: 0 },
    { path: ["limits", "protocolAllowanceBytes"], value: 1 },
  ];
  const directory = mkdtempSync(join(tmpdir(), "formatter-audit-contract-"));
  let writes = 0;
  const guardedEffect = (value: unknown) => {
    parseAuditContract(value);
    writes++;
    writeFileSync(join(directory, "marker"), "synthetic");
  };
  try {
    guardedEffect(fixture());
    assert.equal(writes, 1);
    rmSync(join(directory, "marker"));
    writes = 0;
    for (const fault of faults) {
      const contract = fixture();
      set(contract, fault.path, fault.value, fault.remove);
      assert.throws(() => guardedEffect(contract));
    }
    for (const name of [...AUDIT_REQUIRED_ARTIFACTS, ...AUDIT_COHORT_ARTIFACTS]) {
      const contract = fixture();
      contract.artifacts = contract.artifacts.filter((row) => row.name !== name);
      contract.limits.maximumZipBytes = Math.max(...contract.artifacts.map((row) => row.bytes));
      assert.throws(() => guardedEffect(contract), name);
    }
    const duplicate = fixture();
    duplicate.artifacts[1]!.id = duplicate.artifacts[0]!.id;
    assert.throws(() => guardedEffect(duplicate));
    const sparse = fixture();
    delete sparse.artifacts[0];
    assert.throws(() => guardedEffect(sparse));
    for (const value of [null, [], {}, 7]) assert.throws(() => guardedEffect(value));
    assert.equal(writes, 0);
    assert.deepEqual(readdirSync(directory), []);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
test("official metadata authenticates exact terminal run and every full artifact binding", () => {
  const contract = fixture();
  for (const fault of [
    { path: ["run", "id"], value: 1 },
    { path: ["run", "head_sha"], value: "f".repeat(40) },
    { path: ["run", "run_attempt"], value: 2 },
    { path: ["run", "status"], value: "queued" },
    { path: ["run", "repository", "id"], value: 1 },
    { path: ["run", "head_commit", "id"], value: "f".repeat(40) },
    { path: ["jobs", "jobs", 0, "run_id"], value: 1 },
    { path: ["jobs", "jobs", 0, "run_attempt"], value: 2 },
    { path: ["jobs", "jobs", 0, "head_sha"], value: "f".repeat(40) },
    { path: ["jobs", "jobs", 0, "status"], value: "in_progress" },
    { path: ["jobs", "jobs", 0, "name"], value: "foreign job" },
    { path: ["jobs", "jobs", 0, "steps", 0, "number"], value: "1" },
    { path: ["jobs", "jobs", 0, "completed_at"], value: "invalid" },
    { path: ["artifacts", "total_count"], value: 14 },
    { path: ["artifacts", "artifacts", 0, "digest"], value: `sha256:${"0".repeat(64)}` },
    { path: ["artifacts", "artifacts", 0, "size_in_bytes"], value: 101 },
    { path: ["artifacts", "artifacts", 0, "expired"], value: true },
    { path: ["artifacts", "artifacts", 0, "workflow_run", "head_sha"], value: "f".repeat(40) },
    {
      path: ["artifacts", "artifacts", 0, "archive_download_url"],
      value: "https://foreign.invalid/download",
    },
  ]) {
    const raw = official(contract);
    set(raw, fault.path, fault.value);
    assert.throws(() => authenticateRunAndArtifacts(raw, contract));
  }
  const duplicate = official(contract);
  duplicate.artifacts.artifacts[1] = duplicate.artifacts.artifacts[0]!;
  assert.throws(() => authenticateRunAndArtifacts(duplicate, contract));
  const missing = official(contract);
  missing.artifacts.artifacts.pop();
  assert.throws(() => authenticateRunAndArtifacts(missing, contract));
  const extra = official(contract);
  extra.artifacts.artifacts.push(extra.artifacts.artifacts[0]!);
  assert.throws(() => authenticateRunAndArtifacts(extra, contract));
});
