// The GitHub REST client the CI report commands share: a token, JSON in and out,
// and a bounded retry for the 5xx answers the Actions API gives under load.

export type GitHubApi = (endpoint: string, method?: string, body?: unknown) => Promise<unknown>;

export interface Repository {
  readonly name: string;
  readonly api: GitHubApi;
}

/** Reads `GITHUB_REPOSITORY` and `GH_TOKEN`, as a workflow step and `gh auth token` provide them. */
export function repositoryFromEnvironment(env: NodeJS.ProcessEnv = process.env): Repository {
  const name = env.GITHUB_REPOSITORY ?? "";
  const token = env.GH_TOKEN ?? "";
  if (!/^[\w.-]+\/[\w.-]+$/u.test(name) || !token) {
    throw new Error("GITHUB_REPOSITORY and GH_TOKEN are required");
  }
  const api: GitHubApi = async (endpoint, method = "GET", body) => {
    for (let attempt = 1; ; attempt += 1) {
      const response = await fetch(`https://api.github.com/${endpoint}`, {
        method,
        signal: AbortSignal.timeout(30_000),
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      if (response.ok) return response.json();
      // Only a read is safe to repeat.
      if (method !== "GET" || response.status < 500 || attempt === 4) {
        throw new Error(`GitHub ${response.status}: ${method} ${endpoint}`);
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 2_000));
    }
  };
  return { name, api };
}

export interface RunJob {
  readonly name: string;
  readonly conclusion: string | null;
  readonly labels: readonly string[];
  readonly created_at: string;
  readonly started_at: string | null;
  readonly completed_at: string | null;
  readonly steps?: readonly { readonly name: string; readonly conclusion: string | null }[];
}

// A run here has about 100 jobs, and a full page of them is answered with 502.
const jobPage = 30;

/** Every job of an explicit attempt; callers without a captured snapshot can request latest. */
export async function listRunJobs(
  repository: Repository,
  run: number,
  attempt?: number,
): Promise<RunJob[]> {
  if (attempt !== undefined && (!Number.isSafeInteger(attempt) || attempt < 1)) {
    throw new Error("A run attempt must be a positive integer");
  }
  const endpoint =
    `repos/${repository.name}/actions/runs/${run}` +
    (attempt === undefined ? "/jobs?filter=latest&" : `/attempts/${attempt}/jobs?`);
  const jobs: RunJob[] = [];
  for (let page = 1; ; page += 1) {
    const response = (await repository.api(`${endpoint}per_page=${jobPage}&page=${page}`)) as {
      jobs: RunJob[];
    };
    jobs.push(...response.jobs);
    if (response.jobs.length < jobPage) return jobs;
  }
}
