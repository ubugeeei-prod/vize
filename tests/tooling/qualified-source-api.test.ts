import assert from "node:assert/strict";
import { test } from "node:test";
import {
  authenticateQualifiedProducer,
  fetchQualifiedSourceApi,
  type QualifiedApiRead,
} from "../differential/qualified-source-api.ts";
import type { QualifiedSourceIdentity } from "../differential/qualified-source-schema.ts";

const identity: QualifiedSourceIdentity = {
  repository: "owner/vize",
  sourceRevision: "1".repeat(40),
  sourceTree: "2".repeat(40),
  workflowPath: ".github/workflows/check.yml",
  workflowRef: "owner/vize/.github/workflows/check.yml@refs/heads/main",
  workflowSha: "1".repeat(40),
  event: "workflow_dispatch",
  runId: 42,
  runAttempt: 1,
};

function reader(pages: unknown[]): { read: QualifiedApiRead; routes: string[] } {
  const routes: string[] = [];
  return {
    routes,
    read(route) {
      routes.push(route);
      if (route.endsWith("/actions/runs/42")) return { id: 42, run_attempt: 1 };
      if (route.includes("/git/commits/"))
        return { sha: identity.sourceRevision, tree: { sha: identity.sourceTree } };
      assert.match(route, /\/runs\/42\/attempts\/1\/jobs\?per_page=100&page=\d+$/);
      const page = Number(route.split("page=").at(-1));
      assert(page > 0 && page <= pages.length, "unexpected missing page");
      return pages[page - 1];
    },
  };
}

test("read-only transport retains every original-attempt job across pages", () => {
  const first = Array.from({ length: 100 }, (_, index) => ({
    id: index + 1,
    extra: { original: true },
  }));
  const last = [{ id: 101, extra: { original: true } }];
  const api = reader([
    { total_count: 101, jobs: first },
    { total_count: 101, jobs: last },
  ]);
  const result = fetchQualifiedSourceApi(identity, api.read);
  assert.equal(result.jobs.total_count, 101);
  assert.deepEqual(result.jobs.jobs, [...first, ...last]);
  assert.equal(api.routes.length, 5);
  assert(api.routes[1]?.includes("/attempts/1/jobs"));
  assert(api.routes[2]?.endsWith("page=2"));
});

test("empty inventory is preserved as missing proof rather than fabricated jobs", () => {
  const api = reader([{ total_count: 0, jobs: [] }]);
  assert.deepEqual(fetchQualifiedSourceApi(identity, api.read).jobs, { total_count: 0, jobs: [] });
});

test("pagination rejects changing totals, duplicates, missing pages and malformed records", () => {
  for (const pages of [
    [
      { total_count: 2, jobs: [{ id: 1 }] },
      { total_count: 3, jobs: [{ id: 2 }] },
    ],
    [
      { total_count: 2, jobs: [{ id: 1 }] },
      { total_count: 2, jobs: [{ id: 1 }] },
    ],
    [
      { total_count: 2, jobs: [{ id: 1 }] },
      { total_count: 2, jobs: [] },
    ],
    [{ total_count: 1, jobs: [{ id: 1 }, { id: 2 }] }],
    [{ total_count: -1, jobs: [] }],
    [{ total_count: "1", jobs: [{ id: 1 }] }],
    [{ total_count: 1, jobs: [{ id: 0 }] }],
    [{ total_count: 101, jobs: Array.from({ length: 101 }, (_, i) => ({ id: i + 1 })) }],
    [null],
  ]) {
    const api = reader(pages);
    assert.throws(() => fetchQualifiedSourceApi(identity, api.read));
    assert(!api.routes.some((route) => route.includes("/git/commits/")));
  }
});

test("current attempt must agree before fetching historical attempt jobs", () => {
  const routes: string[] = [];
  assert.throws(
    () =>
      fetchQualifiedSourceApi(identity, (route) => {
        routes.push(route);
        return { id: 42, run_attempt: 2 };
      }),
    /superseded/,
  );
  assert.equal(routes.length, 1);
});

test("a new attempt appearing during pagination invalidates the original snapshot", () => {
  const api = reader([{ total_count: 1, jobs: [{ id: 1 }] }]);
  let runs = 0;
  assert.throws(
    () =>
      fetchQualifiedSourceApi(identity, (route) => {
        const value = api.read(route);
        if (route.endsWith("/actions/runs/42") && ++runs === 2) return { id: 42, run_attempt: 2 };
        return value;
      }),
    /attempt changed during pagination/,
  );
});

test("transport errors cannot return a qualified authority", () => {
  const result = authenticateQualifiedProducer(
    {
      plan: null,
      receipt: null,
      expectation: { ...identity, planSha256: "a".repeat(64), closureSha256: "b".repeat(64) },
    },
    () => {
      throw new Error("original API unavailable");
    },
  );
  assert.equal(result.ready, false);
  assert.equal(result.scope, undefined);
  assert.match(result.blockers.join(), /API unavailable/);
});
