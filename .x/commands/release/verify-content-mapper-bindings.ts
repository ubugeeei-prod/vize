// Re-checks every bound Content Mapper v1 obligation against the GitHub run
// that produced its receipts: the run is at the bound commit, from the named
// workflow and attempt, every named job and step succeeded, the artifact is
// still retained with the same digest, and every named test case passed in the
// artifact's test-cases JSON or in the log of the step that ran it, with the
// step's recorded environment. Every obligation must also name an open issue
// as its owner, and no cited artifact may expire within the margin.
//
// Fail-closed: a missing or expired artifact or log, a closed owner, or any
// other mismatch fails the run. Only transport failures of a fetch are
// retried, a bounded number of times; a verification failure never is.
//
// Usage: node tools/commands/release/verify-content-mapper-bindings.ts
//   [--repo owner/name] [--expiry-margin-days 14]
// Writes a Markdown report to $GITHUB_STEP_SUMMARY when it is set.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  appendFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  type BindingRow,
  type CitedArtifact,
  checkExpiry,
  EXPIRY_MARGIN_DAYS,
  fetchWithRetry,
  renderBindingSummary,
} from "../../support/compat/v1/binding-verification.ts";
import {
  CONTENT_MAPPER_V1_BINDINGS,
  type ContentMapperV1LogEvidence,
  type ContentMapperV1Receipt,
} from "../../support/compat/v1/content-mapper-bindings.ts";
import { verifyMapperPerformance } from "../../support/compat/v1/content-mapper-performance.ts";
import { stepLogEvidence } from "../../support/compat/v1/job-log-evidence.ts";
import { buildV1SupportMatrix } from "../../support/compat/v1/support-matrix.ts";

function flag(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  if (index === -1) return undefined;
  const value = process.argv[index + 1];
  assert.ok(value, `${name} needs a value`);
  return value;
}

const repo = flag("--repo") ?? "ubugeeei-prod/vize";
const marginDays = Number(flag("--expiry-margin-days") ?? EXPIRY_MARGIN_DAYS);
assert.ok(Number.isInteger(marginDays) && marginDays >= 0, "--expiry-margin-days is a day count");

/** One `gh` call; transport failures are retried, a final answer is returned. */
function ghFetch(args: string[]) {
  return fetchWithRetry(`gh ${args.join(" ")}`, () =>
    spawnSync("gh", args, { maxBuffer: 512 * 1024 * 1024 }),
  );
}

function gh(...args: string[]): string {
  const result = ghFetch(args);
  if (result.status !== 0)
    throw new Error(`gh ${args.join(" ")}: ${result.stderr.toString().trim()}`);
  return result.stdout.toString("utf8");
}

function api<T>(route: string): T {
  return JSON.parse(gh("api", "--paginate", "--slurp", route)) as T;
}

interface Run {
  display_title: string;
  event: string;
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
  expires_at: string | null;
}

function passedCases(runId: number, artifact: string, performance: boolean): Map<string, string> {
  const directory = mkdtempSync(path.join(tmpdir(), "vize-binding-"));
  try {
    // A partial download from a failed attempt must not mix into the next one.
    const result = fetchWithRetry(`download ${artifact}`, () => {
      rmSync(directory, { recursive: true, force: true });
      return spawnSync("gh", [
        "run",
        "download",
        String(runId),
        "-R",
        repo,
        "-n",
        artifact,
        "-D",
        directory,
      ]);
    });
    assert.equal(result.status, 0, `${artifact}: ${result.stderr.toString().trim()}`);
    if (performance) {
      const read = (name: string) => JSON.parse(readFileSync(path.join(directory, name), "utf8"));
      verifyMapperPerformance(read("pair-linux-ext4.json"), read("edit-phases.json"));
    }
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

/** The attempt's log archive. GitHub deletes it after the log retention period. */
function logArchive(label: string, receipt: ContentMapperV1Receipt): string {
  const route = `repos/${repo}/actions/runs/${receipt.runId}/attempts/${receipt.runAttempt}/logs`;
  const known = logArchives.get(route);
  if (known) return known;
  const directory = mkdtempSync(path.join(tmpdir(), "vize-binding-log-"));
  process.once("exit", () => rmSync(directory, { recursive: true, force: true }));
  const archive = path.join(directory, "logs.zip");
  const download = ghFetch(["api", route]);
  const reason = download.stderr.toString();
  assert.doesNotMatch(reason, /HTTP (?:404|410)/u, `${label}: job log expired or is missing`);
  assert.equal(download.status, 0, `${route}: ${reason.trim()}`);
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
): void {
  const evidence = stepLogEvidence(jobLog(logArchive(label, receipt), receipt.job), log.command);
  for (const [name, value] of Object.entries(log.environment))
    assert.equal(evidence.environment.get(name), value, `${label}: ${name} differs in the step`);
  for (const name of log.cases)
    assert.equal(evidence.outcomes.get(name), "passed", `${label}: case ${name} did not pass`);
}

const receiptLabel = (receipt: ContentMapperV1Receipt) =>
  `${receipt.workflow}#${receipt.runId}/${receipt.runAttempt} ${receipt.artifact}`;

/** Verifies one receipt and returns its artifact's expiry date. */
function verifyReceipt(
  candidateSource: string,
  receipt: ContentMapperV1Receipt,
  performance: boolean,
): string {
  const label = receiptLabel(receipt);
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
  assert.equal(artifact.expired, false, `${label}: artifact expired`);
  assert.ok(artifact.expires_at, `${label}: artifact has no expiry date`);
  assert.equal(artifact.digest, receipt.digest, `${label}: artifact digest changed`);

  if (receipt.log !== null) verifyLog(label, receipt, receipt.log);
  if (performance) {
    assert.equal(receipt.workflow, ".github/workflows/03-typecheck-compare.yml");
    assert.equal(receipt.job, "mapper-linux");
    assert.equal(receipt.artifact, "pair-linux");
    assert.equal(run.event, "workflow_dispatch");
    assert.equal(run.run_attempt, receipt.runAttempt);
    assert.equal(run.conclusion, "success");
    assert.equal(
      run.display_title,
      "Type-check content-mapper-edits " +
        candidateSource +
        " vs b5a7df3af85cfa2c602fb0c1a78b7ac556b54173",
    );
  }
  if (performance || receipt.cases.length > 0) {
    const outcomes = passedCases(receipt.runId, receipt.artifact, performance);
    for (const name of receipt.cases)
      assert.equal(outcomes.get(name), "passed", `${label}: case ${name} did not pass`);
  }
  return artifact.expires_at;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const failures: string[] = [];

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
  try {
    const { state } = JSON.parse(gh("api", `repos/${repo}/issues/${issue}`)) as { state: string };
    assert.equal(state, "open", `issue ${issue} owns a Content Mapper obligation but is ${state}`);
  } catch (error) {
    failures.push(message(error));
  }
}
console.log(`Checked ${owners.size} owner issues`);

const rows: BindingRow[] = [];
const cited: CitedArtifact[] = [];
for (const binding of CONTENT_MAPPER_V1_BINDINGS) {
  const receipts: BindingRow["receipts"][number][] = [];
  for (const receipt of binding.receipts) {
    let expiresAt: string | null = null;
    try {
      expiresAt = verifyReceipt(
        binding.candidateSource,
        receipt,
        binding.obligations.includes("cold-warm-edit"),
      );
      cited.push({ label: receiptLabel(receipt), expiresAt });
    } catch (error) {
      failures.push(message(error));
    }
    receipts.push({ ...receipt, expiresAt });
  }
  rows.push({
    obligations: binding.obligations,
    candidateSource: binding.candidateSource,
    receipts,
  });
  console.log(
    `Checked ${binding.obligations.length} obligations at ${binding.candidateSource.slice(0, 10)}`,
  );
}

const expiry = checkExpiry(
  [...new Map(cited.map((artifact) => [artifact.label, artifact])).values()],
  new Date(),
  marginDays,
);
for (const { label, expiresAt } of expiry.expiring)
  failures.push(`${label}: artifact expires ${expiresAt.slice(0, 10)}; rebind the receipts first`);

const summary = renderBindingSummary(
  { owners: owners.size, bindings: rows, expiry, marginDays, failures },
  repo,
);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);

const receiptCount = rows.reduce((sum, { receipts }) => sum + receipts.length, 0);
if (expiry.nearest)
  console.log(
    `Nearest artifact expiry: ${expiry.nearest.expiresAt.slice(0, 10)} (${expiry.daysLeft} days left)`,
  );
if (failures.length > 0) {
  const annotate = process.env.GITHUB_ACTIONS === "true";
  for (const failure of failures) console.error(annotate ? `::error::${failure}` : failure);
  console.error(`${failures.length} problem(s) in ${receiptCount} receipts`);
  process.exit(1);
}
console.log(
  `Verified ${owners.size} open owner issues and ${receiptCount} receipts in ${rows.length} bindings`,
);
