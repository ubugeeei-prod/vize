import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  guardLegacyDeletion,
  hasExactSuccessfulCallableAudit,
  hasExactSuccessfulIndependentAudit,
  type CallableAuditIdentity,
} from "../../tools/support/compat/davinci/legacy-deletion-guard.ts";

const identity: CallableAuditIdentity = {
  repository: "example/vize",
  sourceRevision: "a".repeat(40),
  sourceTree: "d".repeat(40),
  runId: 7,
  runAttempt: 2,
  jobId: 14,
  planSha256: "b".repeat(64),
};
const run = {
  id: 7,
  run_attempt: 2,
  repository: { full_name: identity.repository },
  head_repository: { full_name: identity.repository },
  head_commit: { id: identity.sourceRevision, tree_id: identity.sourceTree },
  head_sha: identity.sourceRevision,
  path: ".github/workflows/check.yml",
  event: "merge_group",
  status: "in_progress",
  conclusion: null,
};
const job = {
  id: 14,
  run_id: 7,
  run_attempt: 2,
  head_sha: identity.sourceRevision,
  name: "level-deletion-audit / deletion-readiness",
  status: "completed",
  conclusion: "success",
};

void test("completed callable audit authorizes its candidate without claiming parent success", () => {
  assert.equal(hasExactSuccessfulCallableAudit(run, job, identity), true);
  assert.equal(hasExactSuccessfulCallableAudit({ ...run, status: "queued" }, job, identity), true);
  assert.equal(
    hasExactSuccessfulCallableAudit(
      { ...run, status: "completed", conclusion: "success" },
      job,
      identity,
    ),
    true,
  );
});

void test("failed, missing, stale and cross-source audit authorities reject", () => {
  for (const patch of [
    { id: 8 },
    { run_attempt: 3 },
    { repository: { full_name: "foreign/vize" } },
    { head_repository: { full_name: "foreign/vize" } },
    { head_commit: { id: identity.sourceRevision, tree_id: "e".repeat(40) } },
    { head_sha: "c".repeat(40) },
    { path: ".github/workflows/level-deletion-readiness.yml" },
    { event: "workflow_dispatch" },
    { status: "completed", conclusion: null },
    { status: "completed", conclusion: "failure" },
    { status: "completed", conclusion: "cancelled" },
    { status: "queued", conclusion: "failure" },
  ])
    assert.equal(hasExactSuccessfulCallableAudit({ ...run, ...patch }, job, identity), false);
  for (const patch of [
    { id: 15 },
    { run_id: 8 },
    { run_attempt: 1 },
    { head_sha: "c".repeat(40) },
    { name: "check-js" },
    { status: "in_progress" },
    { conclusion: "failure" },
    { conclusion: "cancelled" },
    { conclusion: "skipped" },
  ])
    assert.equal(hasExactSuccessfulCallableAudit(run, { ...job, ...patch }, identity), false);
  assert.equal(hasExactSuccessfulCallableAudit(run, null, identity), false);
  assert.equal(hasExactSuccessfulCallableAudit(null, job, identity), false);
  assert.equal(hasExactSuccessfulCallableAudit(run, job, { ...identity, planSha256: "" }), false);
});

void test("an independent audit leaf requires its own completed full dispatch", () => {
  const base = { ...run, event: "workflow_dispatch", status: "completed", conclusion: "success" };
  assert.equal(hasExactSuccessfulIndependentAudit(base, job, identity), true);
  for (const patch of [
    { event: "merge_group" },
    { event: "schedule" },
    { status: "in_progress", conclusion: null },
    { status: "queued", conclusion: null },
    { conclusion: "failure" },
    { head_sha: "e".repeat(40) },
  ])
    assert.equal(hasExactSuccessfulIndependentAudit({ ...base, ...patch }, job, identity), false);
  assert.equal(
    hasExactSuccessfulIndependentAudit(base, { ...job, conclusion: "skipped" }, identity),
    false,
  );
});

void test("candidate callable success never substitutes for an independent base audit", () => {
  const cwd = mkdtempSync(join(tmpdir(), "vize-independent-base-audit-"));
  const previousCwd = process.cwd(),
    previousPath = process.env.PATH;
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const env = {
    base: process.env.TEST_BASE_AUDIT,
    run: process.env.TEST_AUDIT_RUN,
    job: process.env.TEST_AUDIT_JOB,
    baseRuns: process.env.TEST_BASE_CHECK_RUNS,
    baseJobs: process.env.TEST_BASE_CHECK_JOBS,
    baseCurrent: process.env.TEST_BASE_CHECK_CURRENT,
    levelCurrent: process.env.TEST_BASE_LEVEL_CURRENT,
  };
  try {
    git("init", "-q");
    git("config", "user.name", "CI Test");
    git("config", "user.email", "ci@example.invalid");
    mkdirSync(join(cwd, "crates/vize_relief"), { recursive: true });
    writeFileSync(join(cwd, "crates/vize_relief/Cargo.toml"), "[package]\nname='vize_relief'\n");
    git("add", ".");
    git("commit", "-qm", "retained manifest");
    const base = git("rev-parse", "HEAD");
    git("rm", "crates/vize_relief/Cargo.toml");
    git("commit", "-qm", "retire manifest");
    const candidate = git("rev-parse", "HEAD");
    const bin = join(cwd, "bin");
    mkdirSync(bin);
    const cli = join(bin, "gh");
    writeFileSync(
      cli,
      `#!${process.execPath}\nconst p=process.argv[3];process.stdout.write(p.includes('/actions/workflows/level-')?process.env.TEST_BASE_AUDIT:p.includes('/actions/workflows/check.yml')?process.env.TEST_BASE_CHECK_RUNS:p.includes('/attempts/')?process.env.TEST_BASE_CHECK_JOBS:p.endsWith('/actions/runs/8')?process.env.TEST_BASE_CHECK_CURRENT:p.endsWith('/actions/runs/9')?process.env.TEST_BASE_LEVEL_CURRENT:p.includes('/actions/jobs/')?process.env.TEST_AUDIT_JOB:process.env.TEST_AUDIT_RUN);\n`,
    );
    chmodSync(cli, 0o755);
    process.env.PATH = `${bin}:${previousPath}`;
    const tree = git("rev-parse", "HEAD^{tree}");
    process.env.TEST_AUDIT_RUN = JSON.stringify({
      ...run,
      head_sha: candidate,
      head_commit: { id: candidate, tree_id: tree },
    });
    process.env.TEST_AUDIT_JOB = JSON.stringify({ ...job, head_sha: candidate });
    process.chdir(cwd);
    const input = {
      baseSha: base,
      candidateSha: candidate,
      repository: identity.repository,
      candidateAudit: { ...identity, sourceRevision: candidate, sourceTree: tree },
    };
    process.env.TEST_BASE_AUDIT = JSON.stringify({ total_count: 0, workflow_runs: [] });
    process.env.TEST_BASE_CHECK_RUNS = JSON.stringify({ total_count: 0, workflow_runs: [] });
    assert.throws(() => guardLegacyDeletion(input), /missing or stale audit blocks deletion/);
    const levelRun = {
      ...run,
      id: 9,
      run_attempt: 1,
      head_sha: base,
      head_commit: { id: base, tree_id: git("rev-parse", `${base}^{tree}`) },
      path: ".github/workflows/level-deletion-readiness.yml",
      event: "workflow_dispatch",
      status: "completed",
      conclusion: "success",
    };
    process.env.TEST_BASE_AUDIT = JSON.stringify({
      total_count: 1,
      workflow_runs: [levelRun],
    });
    process.env.TEST_BASE_LEVEL_CURRENT = JSON.stringify(levelRun);
    assert.doesNotThrow(() => guardLegacyDeletion(input));
    process.env.TEST_BASE_LEVEL_CURRENT = JSON.stringify({
      ...levelRun,
      run_attempt: 2,
      status: "queued",
      conclusion: null,
    });
    assert.throws(() => guardLegacyDeletion(input), /missing or stale audit blocks deletion/);
    process.env.TEST_BASE_LEVEL_CURRENT = JSON.stringify(levelRun);
    process.env.TEST_BASE_AUDIT = JSON.stringify({ total_count: 0, workflow_runs: [] });
    const baseRun = {
      ...run,
      id: 8,
      run_attempt: 1,
      event: "workflow_dispatch",
      head_sha: base,
      head_commit: { id: base, tree_id: git("rev-parse", `${base}^{tree}`) },
      status: "completed",
      conclusion: "success",
    };
    const baseJob = { ...job, id: 15, run_id: 8, run_attempt: 1, head_sha: base };
    const finalizer = { ...baseJob, id: 16, name: "qualified-source-final" };
    process.env.TEST_BASE_CHECK_RUNS = JSON.stringify({ total_count: 1, workflow_runs: [baseRun] });
    process.env.TEST_BASE_CHECK_JOBS = JSON.stringify([
      { total_count: 2, jobs: [baseJob, finalizer] },
    ]);
    process.env.TEST_BASE_CHECK_CURRENT = JSON.stringify(baseRun);
    assert.doesNotThrow(() => guardLegacyDeletion(input));
    for (const patch of [
      { status: "in_progress", conclusion: null },
      { conclusion: "failure" },
      { conclusion: "cancelled" },
      { conclusion: "skipped" },
      { run_attempt: 2 },
    ]) {
      process.env.TEST_BASE_CHECK_JOBS = JSON.stringify([
        { total_count: 2, jobs: [baseJob, { ...finalizer, ...patch }] },
      ]);
      assert.throws(
        () => guardLegacyDeletion(input),
        /missing or stale audit|another source\/run\/attempt/,
      );
    }
    process.env.TEST_BASE_CHECK_JOBS = JSON.stringify([{ total_count: 1, jobs: [baseJob] }]);
    assert.throws(() => guardLegacyDeletion(input), /missing or stale audit blocks deletion/);
    process.env.TEST_BASE_CHECK_JOBS = JSON.stringify([
      { total_count: 2, jobs: [baseJob, finalizer] },
    ]);
    process.env.TEST_BASE_CHECK_CURRENT = JSON.stringify({ ...baseRun, conclusion: "failure" });
    assert.throws(() => guardLegacyDeletion(input), /missing or stale audit blocks deletion/);
    process.env.TEST_BASE_CHECK_CURRENT = JSON.stringify({
      ...baseRun,
      run_attempt: 2,
      status: "queued",
      conclusion: null,
    });
    assert.throws(() => guardLegacyDeletion(input), /missing or stale audit blocks deletion/);
    process.env.TEST_BASE_CHECK_CURRENT = JSON.stringify({
      ...baseRun,
      run_attempt: 2,
      conclusion: "failure",
    });
    assert.throws(() => guardLegacyDeletion(input), /missing or stale audit blocks deletion/);
    process.env.TEST_BASE_CHECK_CURRENT = JSON.stringify(baseRun);
    process.env.TEST_BASE_CHECK_JOBS = JSON.stringify([
      { total_count: 3, jobs: [baseJob, finalizer] },
    ]);
    assert.throws(() => guardLegacyDeletion(input), /incomplete or duplicated/);
    process.env.TEST_BASE_CHECK_JOBS = JSON.stringify([
      { total_count: 2, jobs: [baseJob, finalizer] },
    ]);
    process.env.TEST_AUDIT_JOB = JSON.stringify({
      ...job,
      head_sha: candidate,
      conclusion: "failure",
    });
    assert.throws(() => guardLegacyDeletion(input), /missing or stale audit blocks deletion/);
  } finally {
    process.chdir(previousCwd);
    process.env.PATH = previousPath;
    for (const [name, value] of Object.entries({
      TEST_BASE_AUDIT: env.base,
      TEST_AUDIT_RUN: env.run,
      TEST_AUDIT_JOB: env.job,
      TEST_BASE_CHECK_RUNS: env.baseRuns,
      TEST_BASE_CHECK_JOBS: env.baseJobs,
      TEST_BASE_CHECK_CURRENT: env.baseCurrent,
      TEST_BASE_LEVEL_CURRENT: env.levelCurrent,
    })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(cwd, { recursive: true, force: true });
  }
});
