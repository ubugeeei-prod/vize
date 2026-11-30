import assert from "node:assert/strict";
import { test } from "node:test";
import { publicationState } from "../../tools/support/compat/github/docs-deployment-history.ts";
import type { PublisherJob } from "../../tools/support/compat/github/docs-deployment-policy.ts";
import { history } from "./support/docs-deployment-history.ts";
import { repositoryId, run, sourceSha } from "./support/docs-deployment.ts";

function failedSetup(path = ".github/workflows/deploy-docs.yml") {
  const fixture = history();
  const { values, lists, deployment } = fixture;
  const publisher = run({ id: 333, path, event: "workflow_run", conclusion: "failure" });
  const job: PublisherJob = {
    id: 444,
    run_id: publisher.id,
    run_attempt: 1,
    head_sha: publisher.head_sha,
    status: "completed",
    steps: [
      {
        name: "Set up job",
        conclusion: "failure",
        started_at: "2026-10-10T01:40:00Z",
        completed_at: "2026-10-10T01:40:02Z",
      },
    ],
  };
  values.set("/actions/jobs/444", job);
  values.set("/actions/runs/333/attempts/1", publisher);
  values.set("/deployments?environment=github-pages&per_page=100&page=1", [
    { ...deployment, id: 555, environment: "github-pages", created_at: "2026-10-10T01:40:00Z" },
  ]);
  lists.set("/deployments/555/statuses", [
    { state: "failure", log_url: "https://github.com/ubugeeei-prod/vize/actions/runs/333/job/444" },
  ]);
  return { ...fixture, failedJob: job };
}

test("an authenticated failed runner setup cannot advance or block actual Pages custody", async () => {
  const { api, failedJob } = failedSetup();
  const state = await publicationState(api, repositoryId, 0);
  assert.equal(state.floor?.sourceSha, sourceSha);
  assert.deepEqual(state.outstanding.environmentIds, []);
  assert.deepEqual(state.outstanding.publisherAttempts, []);
  // The environment URL can also refer to a run already observed in history.
  const known = failedSetup();
  known.lists.set(
    "/actions/workflows/deploy-docs.yml/runs?branch=main&created=" +
      encodeURIComponent(">=" + known.receipt.outstanding.since),
    [{ id: failedJob.run_id, run_attempt: 1 }],
  );
  known.lists.set("/actions/runs/333/attempts/1/jobs", [known.failedJob]);
  assert.equal((await publicationState(known.api, repositoryId, 0)).floor?.sourceSha, sourceSha);
});

test("a missing Pages step without exact authenticated setup failure remains uncertain", async () => {
  for (const change of [
    (job: PublisherJob) => (job.steps = []),
    (job: PublisherJob) => (job.steps[0].name = "Validate completed build"),
    (job: PublisherJob) => (job.steps[0].conclusion = "success"),
    (job: PublisherJob) => (job.steps[0].conclusion = null),
    (job: PublisherJob) => (job.steps[0].started_at = null),
    (job: PublisherJob) => (job.steps[0].completed_at = "invalid"),
    (job: PublisherJob) => (job.steps[0].completed_at = "2026-10-10T01:39:59Z"),
    (job: PublisherJob) => job.steps.push({ ...job.steps[0], name: "Run workflow code" }),
  ]) {
    const { api, failedJob } = failedSetup();
    change(failedJob);
    await assert.rejects(
      () => publicationState(api, repositoryId, 0),
      /later Pages environment effect/,
    );
  }
  const { api } = failedSetup(".github/workflows/unknown.yml");
  await assert.rejects(
    () => publicationState(api, repositoryId, 0),
    /later Pages environment effect/,
  );
});
