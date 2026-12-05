import assert from "node:assert/strict";
import test from "node:test";
import { parse } from "yaml";
import {
  cancelObsoleteMergeGroup,
  cleanObsoleteMergeGroups,
} from "../../tools/support/compat/github/cancel-obsolete-merge-groups.ts";
import { readRepoFile } from "./support/github-workflows.ts";

const sha = "a".repeat(40);
type QueueEntry = {
  state: string;
  headCommit: { oid: string } | null;
  pullRequest?: { number: number };
};
const run = {
  id: 1,
  event: "merge_group",
  status: "in_progress",
  head_sha: sha,
  head_branch: `gh-readonly-queue/main/pr-7-${"b".repeat(40)}`,
};
function fixture({
  current = run,
  ref = null,
  heads = [],
  incomplete = false,
  entries,
}: {
  current?: typeof run;
  ref?: { object: { sha: string } } | null;
  heads?: string[];
  incomplete?: boolean;
  entries?: QueueEntry[];
} = {}) {
  const calls: string[] = [];
  const api = async (endpoint: string) => {
    calls.push(endpoint);
    if (endpoint.includes("/git/ref/")) return ref;
    if (endpoint === "graphql")
      return {
        data: {
          repository: {
            mergeQueue: {
              entries: {
                pageInfo: { hasNextPage: incomplete },
                nodes:
                  entries ??
                  heads.map((oid) => ({ state: "AWAITING_CHECKS", headCommit: { oid } })),
              },
            },
          },
        },
      };
    if (endpoint.endsWith("/cancel")) return {};
    if (endpoint.includes("?event="))
      return { workflow_runs: endpoint.includes("status=queued") ? [run] : [] };
    return current;
  };
  return { api, calls };
}

void test("coalesces actionable cleanup runs separately from skipped PR events", () => {
  const workflow = parse(
    readRepoFile(".github", "workflows", "cleanup-obsolete-merge-groups.yml"),
  ) as { concurrency: { group: string; "cancel-in-progress": boolean } };
  assert.deepEqual(workflow.concurrency, {
    group:
      "cleanup-obsolete-merge-groups-${{ github.event_name == 'workflow_dispatch' || github.event.workflow_run.event == 'merge_group' }}",
    "cancel-in-progress": true,
  });
});

void test("uses one complete queue snapshot for every candidate in a batch", async () => {
  const retained = {
    ...run,
    id: 2,
    head_sha: "c".repeat(40),
    head_branch: `gh-readonly-queue/main/pr-8-${"d".repeat(40)}`,
  };
  const calls: string[] = [];
  const api = async (endpoint: string) => {
    calls.push(endpoint);
    if (endpoint === "graphql")
      return {
        data: {
          repository: {
            mergeQueue: {
              entries: {
                pageInfo: { hasNextPage: false },
                nodes: [{ state: "AWAITING_CHECKS", headCommit: { oid: retained.head_sha } }],
              },
            },
          },
        },
      };
    if (endpoint.includes("/git/ref/")) return null;
    if (endpoint.endsWith("/cancel")) return {};
    if (endpoint.includes("?event="))
      return { workflow_runs: endpoint.includes("status=queued") ? [run, retained] : [] };
    if (endpoint.endsWith("/1")) return run;
    if (endpoint.endsWith("/2")) return retained;
    throw new Error(`Unexpected API call: ${endpoint}`);
  };
  const results = await cleanObsoleteMergeGroups(api, "owner/repo");
  assert.deepEqual(
    results.map(({ run: current, reason }) => [current.id, reason]),
    [
      [1, "cancel-requested: absent queue head and obsolete ref"],
      [2, "current-queue-head"],
    ],
  );
  assert.equal(calls.filter((call) => call === "graphql").length, 1);
  assert.deepEqual(
    calls.filter((call) => call.endsWith("/cancel")),
    ["repos/owner/repo/actions/runs/1/cancel"],
  );
  assert.ok(calls.indexOf("graphql") < calls.indexOf("repos/owner/repo/actions/runs/1"));
});

void test("retains a live queue candidate even after its temporary ref disappears", async () => {
  const { api, calls } = fixture();
  assert.equal(
    (await cancelObsoleteMergeGroup(api, "owner/repo", 1, new Set([sha]))).reason,
    "current-queue-head",
  );
  assert.equal(calls.includes("graphql"), false);
  assert.equal(
    calls.some((call) => call.endsWith("/cancel")),
    false,
  );
});

void test("an unmergeable PR retains all its runs without blocking unrelated obsolete cleanup", async () => {
  for (const number of [7, 8]) {
    const { api, calls } = fixture({
      entries: [{ state: "UNMERGEABLE", headCommit: null, pullRequest: { number } }],
    });
    const [result] = await cleanObsoleteMergeGroups(api, "owner/repo");
    assert.equal(
      result!.reason,
      number === 7
        ? "unresolved-queue-entry"
        : "cancel-requested: absent queue head and obsolete ref",
    );
    assert.equal(
      calls.some((call) => call.endsWith("/cancel")),
      number !== 7,
    );
  }
});

void test("a current ref or queue SHA still protects runs alongside unmergeable entries", async () => {
  for (const retainedBy of ["ref", "queue"]) {
    const { api, calls } = fixture({
      ref: retainedBy === "ref" ? { object: { sha } } : null,
      entries: [
        { state: "UNMERGEABLE", headCommit: null, pullRequest: { number: 8 } },
        ...(retainedBy === "queue" ? [{ state: "AWAITING_CHECKS", headCommit: { oid: sha } }] : []),
      ],
    });
    const [result] = await cleanObsoleteMergeGroups(api, "owner/repo");
    assert.equal(result!.reason, retainedBy === "ref" ? "current-ref" : "current-queue-head");
    assert.equal(
      calls.some((call) => call.endsWith("/cancel")),
      false,
    );
  }
});

void test("unmergeable entries without a valid PR identity still stop every cancellation", async () => {
  for (const number of [undefined, 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    const { api, calls } = fixture({
      entries: [
        {
          state: "UNMERGEABLE",
          headCommit: null,
          ...(number === undefined ? {} : { pullRequest: { number } }),
        },
      ],
    });
    await assert.rejects(
      cleanObsoleteMergeGroups(api, "owner/repo"),
      /unidentified unmergeable entry/,
    );
    assert.equal(
      calls.some((call) => call.endsWith("/cancel")),
      false,
    );
  }
});

void test("unbuilt queued entries do not prevent cleanup of obsolete candidates", async () => {
  const { api, calls } = fixture();
  const built = Array.from({ length: 6 }, (_, index) => ({
    state: "AWAITING_CHECKS",
    headCommit: { oid: String(index + 1).repeat(40) },
  }));
  const results = await cleanObsoleteMergeGroups(async (endpoint) => {
    if (endpoint !== "graphql") return api(endpoint);
    return {
      data: {
        repository: {
          mergeQueue: {
            entries: {
              pageInfo: { hasNextPage: false },
              nodes: [
                ...built,
                { state: "QUEUED", headCommit: null },
                { state: "QUEUED", headCommit: null },
              ],
            },
          },
        },
      },
    };
  }, "owner/repo");
  assert.deepEqual(
    results.map(({ run: current, reason }) => [current.id, reason]),
    [[1, "cancel-requested: absent queue head and obsolete ref"]],
  );
  assert.equal(calls.at(-1), "repos/owner/repo/actions/runs/1/cancel");
});

void test("retains a current ref and never cancels PRs, releases, completed runs, or other queues", async () => {
  for (const current of [
    { ...run, event: "pull_request" },
    { ...run, event: "workflow_dispatch" },
    { ...run, status: "completed" },
    { ...run, head_branch: run.head_branch.replace("/main/", "/other/") },
  ]) {
    const { api, calls } = fixture({ current });
    await cancelObsoleteMergeGroup(api, "owner/repo", 1, new Set());
    assert.equal(calls.length, 1);
  }
  const { api, calls } = fixture({ ref: { object: { sha } } });
  assert.equal(
    (await cancelObsoleteMergeGroup(api, "owner/repo", 1, new Set())).reason,
    "current-ref",
  );
  assert.equal(calls.length, 2);
});

void test("fails closed on incomplete or unavailable queue evidence", async () => {
  const { api, calls } = fixture({ incomplete: true });
  await assert.rejects(cleanObsoleteMergeGroups(api, "owner/repo"), /incomplete queue/u);
  assert.equal(
    calls.some((call) => call.endsWith("/cancel")),
    false,
  );
  await assert.rejects(
    cleanObsoleteMergeGroups(async (endpoint) => {
      if (endpoint === "graphql") throw new Error("API unavailable");
      return api(endpoint);
    }, "owner/repo"),
    /API unavailable/u,
  );

  const unresolved = fixture();
  await assert.rejects(
    cleanObsoleteMergeGroups(async (endpoint) => {
      if (endpoint !== "graphql") return unresolved.api(endpoint);
      return {
        data: {
          repository: {
            mergeQueue: {
              entries: {
                pageInfo: { hasNextPage: false },
                nodes: [{ state: "AWAITING_CHECKS", headCommit: null }],
              },
            },
          },
        },
      };
    }, "owner/repo"),
    /unresolved queue head/u,
  );
  assert.equal(
    unresolved.calls.some((call) => call.endsWith("/cancel")),
    false,
  );
});

void test("lists only merge-group statuses and revalidates each candidate before cancellation", async () => {
  const { api, calls } = fixture();
  assert.equal((await cleanObsoleteMergeGroups(api, "owner/repo")).length, 1);
  assert.equal(calls.filter((call) => call.includes("?event=merge_group&status=")).length, 5);
  assert.equal(calls.filter((call) => call === "graphql").length, 1);
  assert.equal(calls.at(-1), "repos/owner/repo/actions/runs/1/cancel");
});

void test("reports a completed cancellation race without treating it as accepted", async () => {
  const { api } = fixture();
  const result = await cancelObsoleteMergeGroup(
    async (endpoint) => (endpoint.endsWith("/cancel") ? { alreadyCompleted: true } : api(endpoint)),
    "owner/repo",
    1,
    new Set(),
  );
  assert.equal(result.reason, "completed-during-check");
});
