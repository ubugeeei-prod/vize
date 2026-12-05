// Reports scheduled-workflow, main-branch and merge-queue health from the Actions
// API. With `--publish` it rewrites the body of the one open report issue (creating
// it once) and comments only when a schedule becomes chronic or recovers.
import fs from "node:fs";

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
  path: string;
  event: string;
  conclusion: string | null;
  created_at: string;
  updated_at: string;
  html_url: string;
}
interface ApiJob {
  name: string;
  conclusion: string | null;
  steps?: { name: string; conclusion: string | null }[];
}
interface ApiIssue {
  number: number;
  body: string | null;
  pull_request?: unknown;
}

const repository = process.env.GITHUB_REPOSITORY ?? "";
const token = process.env.GH_TOKEN ?? "";
if (!/^[\w.-]+\/[\w.-]+$/u.test(repository) || !token) {
  throw new Error("GITHUB_REPOSITORY and GH_TOKEN are required");
}

async function api(endpoint: string, method = "GET", body?: unknown): Promise<unknown> {
  // The runs API answers 502 under load; a GET is safe to repeat.
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch(`https://api.github.com/${endpoint}`, {
      method,
      signal: AbortSignal.timeout(30_000),
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (response.ok) return response.json();
    if (method !== "GET" || response.status < 500 || attempt === 4) {
      throw new Error(`GitHub ${response.status}: ${method} ${endpoint}`);
    }
    await new Promise((resolve) => setTimeout(resolve, attempt * 2_000));
  }
}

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
      runs.push({
        id: run.id,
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

async function failedJobs(runId: number): Promise<string[]> {
  const response = (await api(
    `repos/${repository}/actions/runs/${runId}/jobs?filter=latest&per_page=100`,
  )) as { jobs: ApiJob[] };
  const lines = response.jobs
    .filter((job) => job.conclusion === "failure" || job.conclusion === "timed_out")
    .map((job) => {
      const step = job.steps?.find((entry) => entry.conclusion === "failure")?.name;
      return step ? `${job.name}: ${step}` : job.name;
    });
  // A gate job that only repeats its dependencies' failure adds nothing.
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
].flatMap((health) => (health.latestFailure ? [health.latestFailure.id] : []));
const jobs = new Map<number, readonly string[]>();
for (const id of new Set(explained)) jobs.set(id, await failedJobs(id));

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
