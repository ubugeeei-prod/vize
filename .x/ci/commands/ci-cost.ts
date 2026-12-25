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

interface Sample {
  readonly id: number;
  readonly run_attempt: number;
  readonly head_sha: string;
  readonly created_at: string;
  readonly html_url: string;
}

async function successfulRuns(event: string): Promise<Sample[]> {
  const response = (await api(
    `repos/${repository.name}/actions/workflows/${values.workflow}/runs?event=${encodeURIComponent(event)}&status=success&per_page=${sample}`,
  )) as { workflow_runs: Sample[] };
  return response.workflow_runs;
}

async function jobsOf(run: Sample): Promise<Job[]> {
  if (!Number.isSafeInteger(run.run_attempt) || run.run_attempt < 1) {
    throw new Error(`Run ${run.id} has no valid sampled attempt`);
  }
  return (await listRunJobs(repository, run.id, run.run_attempt)).map((job) => ({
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
  const sample = await successfulRuns(event);
  // Sequential: a burst of job listings is what the API answers with 502.
  for (const run of sample) runs.push(await jobsOf(run));
  console.log(renderCost(summarizeCost(runs), `${values.workflow}, ${event}`));
  console.log(
    [
      "<details><summary>Sampled runs and source commits</summary>",
      "",
      "| Run / attempt | Created (UTC) | Source SHA |",
      "| --- | --- | --- |",
      ...sample.map(
        (run) =>
          `| [${run.id} / ${run.run_attempt}](${run.html_url}/attempts/${run.run_attempt}) | ${run.created_at} | ${run.head_sha} |`,
      ),
      "",
      "</details>",
      "",
    ].join("\n"),
  );
}
