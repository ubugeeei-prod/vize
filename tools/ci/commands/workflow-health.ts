// Reports scheduled-workflow, main-branch and merge-queue health from the Actions
// API. With `--publish` it rewrites the body of the one open report issue (creating
// it once) and comments only when a schedule becomes chronic or recovers.
import fs from "node:fs";

import { listRunJobs, repositoryFromEnvironment } from "../../support/ci/github-api.ts";
import {
  buildReport,
  previousChronic,
  renderReport,
  renderTransitions,
  reportMarker,
  transitions,
  type Run,
} from "../../support/ci/workflow-health.ts";

const scheduleDays = 14;
const recentDays = 2;
const issueTitle = "chore(ci): workflow health report";
const issueLabel = "area:ci";

interface ApiRun {
  id: number;
  run_attempt: number;
  path: string;
  event: string;
  conclusion: string | null;
  created_at: string;
  updated_at: string;
  html_url: string;
}
interface ApiIssue {
  number: number;
  body: string | null;
  pull_request?: unknown;
}

const source = repositoryFromEnvironment();
const { name: repository, api } = source;

const sourceWarnings: string[] = [];

// The API serves at most 1,000 results per filter. Report the observation limit
// rather than presenting a truncated sample as the complete time window.
async function listRuns(scope: string, filter: string, days: number): Promise<Run[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const runs: Run[] = [];
  for (let page = 1; page <= 10; page += 1) {
    const query = `${filter}&status=completed&created=${encodeURIComponent(`>=${since}`)}&per_page=100&page=${page}`;
    const response = (await api(`repos/${repository}/actions/${scope}?${query}`)) as {
      workflow_runs: ApiRun[];
      total_count?: number;
    };
    for (const run of response.workflow_runs) {
      if (!Number.isSafeInteger(run.run_attempt) || run.run_attempt < 1) {
        throw new Error(`Invalid Actions attempt for run ${run.id}`);
      }
      runs.push({
        id: run.id,
        attempt: run.run_attempt,
        path: run.path,
        event: run.event,
        conclusion: run.conclusion,
        createdAt: run.created_at,
        updatedAt: run.updated_at,
        url: run.html_url,
      });
    }
    if (response.workflow_runs.length < 100) break;
    if (page === 10 && (response.total_count === undefined || response.total_count > runs.length)) {
      sourceWarnings.push(
        `${scope} (${filter}): only the newest ${runs.length} completed runs were observed because of the API's 1,000-run limit. Earlier failures may be missing.`,
      );
    }
  }
  return runs;
}

async function workflowFiles(): Promise<Set<string>> {
  const entries = (await api(`repos/${repository}/contents/.github/workflows`)) as {
    path: string;
  }[];
  return new Set(entries.map((entry) => entry.path));
}

async function failedJobs(run: Run): Promise<string[]> {
  let jobs;
  try {
    jobs = await listRunJobs(source, run.id, run.attempt);
  } catch {
    // The report matters more than one run's detail.
    return ["job list unavailable"];
  }
  const lines = jobs
    .filter((job) => job.conclusion === "failure" || job.conclusion === "timed_out")
    .map((job) => {
      const step = job.steps?.find((entry) => entry.conclusion === "failure")?.name;
      return step ? `${job.name}: ${step}` : job.name;
    });
  // Bound the inline diagnosis; all jobs remain visible in the linked attempt.
  return lines.length > 3 ? [...lines.slice(0, 3), `and ${lines.length - 3} more`] : lines;
}

async function reportIssue(): Promise<ApiIssue | undefined> {
  const issues = (await api(
    `repos/${repository}/issues?state=open&labels=${encodeURIComponent(issueLabel)}&per_page=100`,
  )) as ApiIssue[];
  return issues.find((issue) => !issue.pull_request && issue.body?.includes(reportMarker));
}

const [files, scheduled, mainPushes, mergeGroups, pullRequests] = await Promise.all([
  workflowFiles(),
  listRuns("runs", "event=schedule", scheduleDays),
  listRuns("runs", "event=push&branch=main", recentDays),
  listRuns("workflows/check.yml/runs", "event=merge_group", recentDays),
  listRuns("workflows/check.yml/runs", "event=pull_request", recentDays),
]);
const report = buildReport({
  scheduled,
  mainPushes,
  checks: [...mergeGroups, ...pullRequests],
  workflowFiles: files,
});

const explained = [
  ...report.schedules.filter((health) => health.state !== "healthy"),
  ...report.main,
].flatMap((health) => (health.latestFailure ? [health.latestFailure] : []));
const jobs = new Map<number, readonly string[]>();
for (const run of new Map(explained.map((run) => [run.id, run])).values()) {
  jobs.set(run.id, await failedJobs(run));
}

const server = process.env.GITHUB_SERVER_URL ?? "https://github.com";
const context = {
  generatedAt: `${new Date().toISOString().slice(0, 16)}Z`,
  repository,
  scheduleDays,
  recentDays,
  runUrl: process.env.GITHUB_RUN_ID
    ? `${server}/${repository}/actions/runs/${process.env.GITHUB_RUN_ID}`
    : undefined,
  failedJobs: jobs,
  sourceWarnings: sourceWarnings.sort(),
};
const publish = process.argv.includes("--publish");
const issue = publish ? await reportIssue() : undefined;
const previous = previousChronic(issue?.body ?? "").filter((path) => files.has(path));
const body = renderReport(report, context, previous);
console.log(body);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, body);

if (publish) {
  if (!issue) {
    const created = (await api(`repos/${repository}/issues`, "POST", {
      title: issueTitle,
      body,
      labels: [issueLabel],
    })) as ApiIssue;
    console.log(`Created report issue #${created.number}`);
  } else {
    const change = renderTransitions(
      transitions(report, previousChronic(issue.body ?? "")),
      context,
    );
    await api(`repos/${repository}/issues/${issue.number}`, "PATCH", { body });
    if (change) {
      await api(`repos/${repository}/issues/${issue.number}/comments`, "POST", { body: change });
    }
    console.log(`Updated report issue #${issue.number}${change ? " and commented" : ""}`);
  }
}
