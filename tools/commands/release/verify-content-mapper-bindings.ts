// Re-checks every bound Content Mapper v1 obligation against the GitHub run
// that produced its receipts: the run is at the bound commit, from the named
// workflow and attempt, every named job and step succeeded, the artifact digest
// matches, and every named test case passed in the artifact's test-cases JSON
// or in the log of the step that ran it, with the step's recorded environment.
// Every obligation must also name an open issue as its owner.
//
// Usage: node tools/commands/release/verify-content-mapper-bindings.ts [--repo owner/name]
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  CONTENT_MAPPER_V1_BINDINGS,
  type ContentMapperV1LogEvidence,
  type ContentMapperV1Receipt,
} from "../../support/compat/v1/content-mapper-bindings.ts";
import { stepLogEvidence } from "../../support/compat/v1/job-log-evidence.ts";
import { buildV1SupportMatrix } from "../../support/compat/v1/support-matrix.ts";

const repoFlag = process.argv.indexOf("--repo");
const repo = repoFlag === -1 ? "ubugeeei-prod/vize" : process.argv[repoFlag + 1];
assert.ok(repo, "--repo needs owner/name");

function gh(...args: string[]): string {
  return execFileSync("gh", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

function api<T>(route: string): T {
  return JSON.parse(gh("api", "--paginate", "--slurp", route)) as T;
}

interface Run {
  head_sha: string;
  path: string;
  run_attempt: number;
  conclusion: string | null;
}
interface Job {
  name: string;
  conclusion: string | null;
  steps?: { name: string; conclusion: string | null }[];
}
interface Artifact {
  name: string;
  digest: string | null;
  expired: boolean;
}

function passedCases(runId: number, artifact: string): Map<string, string> {
  const directory = mkdtempSync(path.join(tmpdir(), "vize-binding-"));
  try {
    gh("run", "download", String(runId), "-R", repo, "-n", artifact, "-D", directory);
    const outcomes = new Map<string, string>();
    for (const file of readdirSync(directory).filter((name) => name.endsWith(".json"))) {
      const report = JSON.parse(readFileSync(path.join(directory, file), "utf8")) as {
        cases?: { name: string; outcome: string }[];
      };
      for (const { name, outcome } of report.cases ?? []) outcomes.set(name, outcome);
    }
    return outcomes;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

const logArchives = new Map<string, string>();

/** The attempt's log archive, or null once GitHub no longer retains it. */
function logArchive(receipt: ContentMapperV1Receipt): string | null {
  const route = `repos/${repo}/actions/runs/${receipt.runId}/attempts/${receipt.runAttempt}/logs`;
  const known = logArchives.get(route);
  if (known) return known;
  const directory = mkdtempSync(path.join(tmpdir(), "vize-binding-log-"));
  process.once("exit", () => rmSync(directory, { recursive: true, force: true }));
  const archive = path.join(directory, "logs.zip");
  const download = spawnSync("gh", ["api", route], { maxBuffer: 512 * 1024 * 1024 });
  if (download.status !== 0) {
    const reason = download.stderr.toString();
    assert.match(reason, /HTTP (?:404|410)/u, `${route}: ${reason}`);
    return null;
  }
  writeFileSync(archive, download.stdout);
  logArchives.set(route, archive);
  return archive;
}

function jobLog(archive: string, job: string): string {
  const unzip = (...args: string[]): string =>
    execFileSync("unzip", args, { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });
  const suffix = `_${job.replaceAll("/", "_")}.txt`;
  const entries = unzip("-Z1", archive)
    .split("\n")
    .filter((name) => /^\d+_/u.test(name) && name.replace(/^\d+/u, "") === suffix);
  assert.equal(entries.length, 1, `${job}: expected one job log, found ${entries.length}`);
  return unzip("-p", archive, entries[0].replaceAll(/[*?[\]\\]/gu, "\\$&"));
}

function verifyLog(
  label: string,
  receipt: ContentMapperV1Receipt,
  log: ContentMapperV1LogEvidence,
): string[] {
  const archive = logArchive(receipt);
  if (archive === null) return [`${label}: job log expired; cases not re-read`];
  const evidence = stepLogEvidence(jobLog(archive, receipt.job), log.command);
  for (const [name, value] of Object.entries(log.environment))
    assert.equal(evidence.environment.get(name), value, `${label}: ${name} differs in the step`);
  for (const name of log.cases)
    assert.equal(evidence.outcomes.get(name), "passed", `${label}: case ${name} did not pass`);
  return [];
}

function verifyReceipt(candidateSource: string, receipt: ContentMapperV1Receipt): string[] {
  const label = `${receipt.workflow}#${receipt.runId}/${receipt.runAttempt} ${receipt.artifact}`;
  const run = JSON.parse(gh("api", `repos/${repo}/actions/runs/${receipt.runId}`)) as Run;
  assert.equal(run.head_sha, candidateSource, `${label}: run is not at the bound commit`);
  assert.equal(run.path, receipt.workflow, `${label}: run came from another workflow`);

  const pages = api<{ jobs: Job[] }[]>(
    `repos/${repo}/actions/runs/${receipt.runId}/attempts/${receipt.runAttempt}/jobs?per_page=100`,
  );
  const job = pages.flatMap(({ jobs }) => jobs).find(({ name }) => name === receipt.job);
  assert.ok(job, `${label}: job ${receipt.job} is missing`);
  assert.equal(job.conclusion, "success", `${label}: job ${receipt.job} did not succeed`);
  const steps = new Map((job.steps ?? []).map(({ name, conclusion }) => [name, conclusion]));
  for (const step of receipt.steps)
    assert.equal(steps.get(step), "success", `${label}: step ${step} did not succeed`);

  const artifacts = api<{ artifacts: Artifact[] }[]>(
    `repos/${repo}/actions/runs/${receipt.runId}/artifacts?per_page=100`,
  ).flatMap(({ artifacts }) => artifacts);
  const artifact = artifacts.find(({ name }) => name === receipt.artifact);
  assert.ok(artifact, `${label}: artifact is missing`);
  assert.equal(artifact.digest, receipt.digest, `${label}: artifact digest changed`);

  const notes = receipt.log === null ? [] : verifyLog(label, receipt, receipt.log);
  if (receipt.cases.length === 0) return notes;
  if (artifact.expired) {
    notes.push(`${label}: artifact expired; digest verified, cases not re-read`);
    return notes;
  }
  const outcomes = passedCases(receipt.runId, receipt.artifact);
  for (const name of receipt.cases)
    assert.equal(outcomes.get(name), "passed", `${label}: case ${name} did not pass`);
  return notes;
}

const { contentMapper } = buildV1SupportMatrix(path.resolve(import.meta.dirname, "../../.."));
const owners = new Set(
  [
    ...contentMapper.semantic,
    ...contentMapper.protocolFeatures,
    ...contentMapper.diagnostics,
    ...contentMapper.lifecycle,
    ...contentMapper.performance,
    ...contentMapper.runtimeAndCorpus,
  ].flatMap(({ issues }): readonly number[] => issues),
);
for (const { issue } of contentMapper.upstreamBlockers) owners.add(issue);
for (const issue of owners) {
  const { state } = JSON.parse(gh("api", `repos/${repo}/issues/${issue}`)) as { state: string };
  assert.equal(state, "open", `issue ${issue} owns a Content Mapper obligation but is ${state}`);
}
console.log(`Verified ${owners.size} open owner issues`);

let receipts = 0;
for (const binding of CONTENT_MAPPER_V1_BINDINGS) {
  for (const receipt of binding.receipts) {
    for (const note of verifyReceipt(binding.candidateSource, receipt)) console.log(note);
    receipts += 1;
  }
  console.log(
    `Verified ${binding.obligations.length} obligations at ${binding.candidateSource.slice(0, 10)}`,
  );
}
console.log(`Verified ${receipts} receipts in ${CONTENT_MAPPER_V1_BINDINGS.length} bindings`);
