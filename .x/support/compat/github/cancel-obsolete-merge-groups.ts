import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

type Run = {
  id: number;
  event: string;
  status: string;
  head_sha: string;
  head_branch: string;
};
type Queue = {
  data: {
    repository: {
      mergeQueue: {
        entries: {
          pageInfo: { hasNextPage: boolean };
          nodes: {
            state: string;
            headCommit: { oid: string } | null;
            pullRequest?: { number: number };
          }[];
        };
      } | null;
    };
  };
};
type Api = (endpoint: string, options?: { method?: string; body?: unknown }) => Promise<unknown>;
export type Cancellation = { run: Run; reason: string; refSha?: string | null };
const activeStatuses = new Set(["queued", "in_progress", "waiting", "pending", "requested"]);
const queueBranch = /^gh-readonly-queue\/main\/pr-(\d+)-[a-f0-9]{40}$/u;

export async function cancelObsoleteMergeGroup(
  api: Api,
  repository: string,
  runId: number,
  queueHeads: ReadonlySet<string>,
  unresolvedPullRequests: ReadonlySet<number> = new Set(),
): Promise<Cancellation> {
  const prefix = `repos/${repository}`;
  const run = (await api(`${prefix}/actions/runs/${runId}`)) as Run;
  const result = { run, reason: "retained" };
  if (
    run.event !== "merge_group" ||
    !activeStatuses.has(run.status) ||
    !queueBranch.test(run.head_branch)
  ) {
    return result;
  }
  const number = Number(queueBranch.exec(run.head_branch)![1]);
  // Protect every historical run for a conflicted entry until its synthetic
  // identity is known; other PRs can still prove that their runs are obsolete.
  if (unresolvedPullRequests.has(number)) return { ...result, reason: "unresolved-queue-entry" };
  const ref = (await api(`${prefix}/git/ref/heads/${run.head_branch}`)) as {
    object: { sha: string };
  } | null;
  if (ref?.object.sha === run.head_sha) return { ...result, reason: "current-ref" };
  // The batch captures one complete queue snapshot after listing candidates,
  // then this fresh run/ref read closes over replacements before each cancel.
  if (queueHeads.has(run.head_sha)) {
    return { ...result, reason: "current-queue-head" };
  }
  const cancellation = await api(`${prefix}/actions/runs/${run.id}/cancel`, { method: "POST" });
  if (cancellation && typeof cancellation === "object" && "alreadyCompleted" in cancellation) {
    return { ...result, reason: "completed-during-check" };
  }
  return {
    run,
    reason: "cancel-requested: absent queue head and obsolete ref",
    refSha: ref?.object.sha ?? null,
  };
}

async function loadMergeQueueSnapshot(api: Api, repository: string) {
  const [owner, name] = repository.split("/");
  const queue = (await api("graphql", {
    method: "POST",
    body: {
      query: `query($owner:String!, $name:String!) {
        repository(owner:$owner, name:$name) {
          mergeQueue(branch:"main") {
            entries(first:100) { pageInfo { hasNextPage } nodes { state headCommit { oid } pullRequest { number } } }
          }
        }
      }`,
      variables: { owner, name },
    },
  })) as Queue;
  const entries = queue.data.repository.mergeQueue?.entries;
  if (!entries || entries.pageInfo.hasNextPage !== false) {
    throw new Error("Refusing cancellation with an incomplete queue");
  }
  const heads = new Set<string>();
  const unresolvedPullRequests = new Set<number>();
  for (const entry of entries.nodes) {
    // Entries beyond the queue's build limit have no synthetic commit yet.
    // They cannot name a running candidate; a fresh ref still protects any
    // candidate materialized after this snapshot.
    if (entry.state === "QUEUED" && entry.headCommit === null) continue;
    if (entry.state === "UNMERGEABLE" && entry.headCommit === null) {
      const number = entry.pullRequest?.number;
      if (typeof number !== "number" || !Number.isSafeInteger(number) || number <= 0)
        throw new Error("Refusing cancellation with an unidentified unmergeable entry");
      unresolvedPullRequests.add(number);
      continue;
    }
    const oid = entry.headCommit?.oid;
    if (!oid || !/^[a-f0-9]{40}$/u.test(oid)) {
      throw new Error("Refusing cancellation with an unresolved queue head");
    }
    heads.add(oid);
  }
  return { heads, unresolvedPullRequests };
}

export async function cleanObsoleteMergeGroups(
  api: Api,
  repository: string,
  record: (results: Cancellation[]) => void = () => {},
): Promise<Cancellation[]> {
  const ids = new Set<number>();
  for (const status of ["queued", "in_progress", "waiting", "pending", "requested"]) {
    for (let page = 1; ; page += 1) {
      const response = (await api(
        `repos/${repository}/actions/runs?event=merge_group&status=${status}&per_page=100&page=${page}`,
      )) as { workflow_runs: Run[] };
      for (const run of response.workflow_runs) ids.add(run.id);
      if (response.workflow_runs.length < 100) break;
    }
  }
  if (ids.size === 0) return [];
  const queue = await loadMergeQueueSnapshot(api, repository);
  const results: Cancellation[] = [];
  for (const id of ids) {
    results.push(
      await cancelObsoleteMergeGroup(
        api,
        repository,
        id,
        queue.heads,
        queue.unresolvedPullRequests,
      ),
    );
    record(results);
  }
  return results;
}

async function main() {
  const repository = process.env.GITHUB_REPOSITORY;
  const token = process.env.GH_TOKEN;
  if (!repository || !/^[\w.-]+\/[\w.-]+$/u.test(repository) || !token) {
    throw new Error("GITHUB_REPOSITORY and GH_TOKEN are required");
  }
  const api: Api = async (endpoint, options = {}) => {
    const response = await fetch(`https://api.github.com/${endpoint}`, {
      method: options.method ?? "GET",
      signal: AbortSignal.timeout(30_000),
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      ...(options.body ? { body: JSON.stringify(options.body) } : {}),
    });
    if (response.status === 404 && endpoint.includes("/git/ref/heads/")) return null;
    if (response.status === 409 && endpoint.endsWith("/cancel")) return { alreadyCompleted: true };
    if (!response.ok) throw new Error(`GitHub ${response.status}: ${endpoint}`);
    const body = await response.text();
    const value: unknown = body ? JSON.parse(body) : null;
    if (value && typeof value === "object" && "errors" in value)
      throw new Error("GitHub GraphQL failed");
    return value;
  };
  const evidencePath = path.join(process.env.RUNNER_TEMP ?? ".", "obsolete-merge-groups.json");
  const record = (results: Cancellation[]) => {
    fs.writeFileSync(
      evidencePath,
      JSON.stringify({ observedAt: new Date().toISOString(), repository, results }, null, 2) + "\n",
    );
  };
  record([]);
  const results = await cleanObsoleteMergeGroups(api, repository, record);
  const cancelled = results.filter((result) => result.reason.startsWith("cancel-requested")).length;
  const summary = `Requested cancellation of ${cancelled} obsolete merge-group runs; retained ${results.length - cancelled}.`;
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
