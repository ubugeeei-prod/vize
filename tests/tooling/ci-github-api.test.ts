import assert from "node:assert/strict";
import { test } from "node:test";

import {
  listRunJobs,
  repositoryFromEnvironment,
  type RunJob,
} from "../../tools/support/ci/github-api.ts";

test("report commands require a repository and token before making requests", () => {
  for (const env of [{}, { GITHUB_REPOSITORY: "owner/repo" }, { GH_TOKEN: "test-token" }]) {
    assert.throws(() => repositoryFromEnvironment(env), /are required/u);
  }
});

test("job listings include every page of the latest attempt", async () => {
  const endpoints: string[] = [];
  const jobs = Array.from({ length: 61 }, (_, index) => ({ name: `job-${index}` }) as RunJob);
  const result = await listRunJobs(
    {
      name: "owner/repo",
      api: async (endpoint) => {
        endpoints.push(endpoint);
        const page = Number(new URL(`https://api.github.com/${endpoint}`).searchParams.get("page"));
        return { jobs: jobs.slice((page - 1) * 30, page * 30) };
      },
    },
    123,
  );
  assert.deepEqual(result, jobs);
  assert.deepEqual(
    endpoints,
    [1, 2, 3].map(
      (page) => `repos/owner/repo/actions/runs/123/jobs?filter=latest&per_page=30&page=${page}`,
    ),
  );
});

test("an unavailable job page fails rather than returning a partial cost sample", async () => {
  await assert.rejects(
    listRunJobs(
      {
        name: "owner/repo",
        api: async (endpoint) => {
          if (endpoint.endsWith("page=1")) return { jobs: Array(30).fill({}) };
          throw new Error("GitHub 502");
        },
      },
      123,
    ),
    /GitHub 502/u,
  );
});

test("cost samples retain their successful attempt when the latest attempt is rerunning", async () => {
  const endpoints: string[] = [];
  const completed = { name: "completed sample", completed_at: "2026-12-05T00:00:00Z" } as RunJob;
  const result = await listRunJobs(
    {
      name: "owner/repo",
      api: async (endpoint) => {
        endpoints.push(endpoint);
        if (endpoint.includes("/attempts/2/jobs?")) {
          return { jobs: endpoint.endsWith("page=1") ? Array(30).fill(completed) : [completed] };
        }
        // The mutable latest attempt has no completed jobs and must never be read.
        return { jobs: [{ name: "rerun", completed_at: null }] };
      },
    },
    123,
    2,
  );
  assert.deepEqual(result, Array(31).fill(completed));
  assert.deepEqual(
    endpoints,
    [1, 2].map(
      (page) => `repos/owner/repo/actions/runs/123/attempts/2/jobs?per_page=30&page=${page}`,
    ),
  );
});

test("an unavailable sampled attempt fails without falling back to latest", async () => {
  const endpoints: string[] = [];
  await assert.rejects(
    listRunJobs(
      {
        name: "owner/repo",
        api: async (endpoint) => {
          endpoints.push(endpoint);
          throw new Error("GitHub 404");
        },
      },
      123,
      2,
    ),
    /GitHub 404/u,
  );
  assert.deepEqual(endpoints, [
    "repos/owner/repo/actions/runs/123/attempts/2/jobs?per_page=30&page=1",
  ]);
});

test("API writes send JSON and never retry a failed mutation", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls += 1;
    assert.equal(url, "https://api.github.com/repos/owner/repo/issues");
    assert.equal(init.method, "POST");
    assert.equal(new Headers(init.headers).get("Content-Type"), "application/json");
    assert.ok(typeof init.body === "string");
    assert.deepEqual(JSON.parse(init.body), { title: "report" });
    return new Response("{}", { status: 503 });
  });
  const { api } = repositoryFromEnvironment({ GITHUB_REPOSITORY: "owner/repo", GH_TOKEN: "test" });
  await assert.rejects(api("repos/owner/repo/issues", "POST", { title: "report" }), /GitHub 503/u);
  assert.equal(calls, 1);
});

test("API reads retry transient server errors but stop on authorization errors", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls += 1;
    return new Response(JSON.stringify({ ok: true }), { status: calls === 1 ? 502 : 200 });
  });
  const { api } = repositoryFromEnvironment({ GITHUB_REPOSITORY: "owner/repo", GH_TOKEN: "test" });
  assert.deepEqual(await api("repos/owner/repo"), { ok: true });
  assert.equal(calls, 2);
  calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls += 1;
    return new Response("{}", { status: 403 });
  });
  await assert.rejects(api("repos/owner/repo"), /GitHub 403/u);
  assert.equal(calls, 1);
});
