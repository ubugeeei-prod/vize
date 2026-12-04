// Prints where a workflow's runner time goes, from its latest successful runs:
//   node tools/ci/commands/ci-cost.ts [--workflow check.yml] [--events pull_request,merge_group] [--runs 30]
// Reads GITHUB_REPOSITORY and GH_TOKEN. Measure with it before and after changing a job.
import { parseArgs } from "node:util";

import { renderCost, summarizeCost, type Job } from "../../support/ci/ci-cost.ts";
import { listRunJobs, repositoryFromEnvironment } from "../../support/ci/github-api.ts";

const { values } = parseArgs({
  options: {
    workflow: { type: "string", default: "check.yml" },
    events: { type: "string", default: "pull_request,merge_group" },
    runs: { type: "string", default: "30" },
  },
});
const sample = Number(values.runs);
if (!Number.isInteger(sample) || sample < 1 || sample > 100) {
  throw new Error("--runs takes an integer from 1 to 100");
}
if (!/^[\w.-]+\.ya?ml$/u.test(values.workflow)) throw new Error("--workflow takes a file name");
const events = values.events.split(",").filter(Boolean);

const repository = repositoryFromEnvironment();
const { api } = repository;

async function successfulRuns(event: string): Promise<number[]> {
  const response = (await api(
    `repos/${repository.name}/actions/workflows/${values.workflow}/runs?event=${encodeURIComponent(event)}&status=success&per_page=${sample}`,
  )) as { workflow_runs: { id: number }[] };
  return response.workflow_runs.map((run) => run.id);
}

async function jobsOf(run: number): Promise<Job[]> {
  return (await listRunJobs(repository, run)).map((job) => ({
    name: job.name,
    conclusion: job.conclusion,
    labels: job.labels,
    createdAt: job.created_at,
    startedAt: job.started_at,
    completedAt: job.completed_at,
  }));
}

for (const event of events) {
  const runs: Job[][] = [];
  // Sequential: a burst of job listings is what the API answers with 502.
  for (const run of await successfulRuns(event)) runs.push(await jobsOf(run));
  console.log(renderCost(summarizeCost(runs), `${values.workflow}, ${event}`));
}
