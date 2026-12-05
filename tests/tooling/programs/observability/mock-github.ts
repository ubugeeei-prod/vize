import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";

// Loaded only in the report CLI's child process. Every unexpected request fails;
// no real network request or mutation can escape this test boundary.
globalThis.fetch = async (input, init) => {
  assert.ok(typeof input === "string");
  const url = new URL(input);
  assert.equal(url.origin, "https://api.github.com");
  assert.equal(init?.method, "GET");
  assert.ok(process.env.SRE_REPORT_TRACE);
  appendFileSync(
    process.env.SRE_REPORT_TRACE,
    JSON.stringify({ path: url.pathname, query: url.search, method: init.method }) + "\n",
  );
  const mode = process.env.SRE_REPORT_SCENARIO;
  let value: unknown;
  if (mode === "cost" || mode === "cost-error") {
    if (url.pathname === "/repos/fixture/repo/actions/workflows/check.yml/runs") {
      assert.equal(url.searchParams.get("event"), "pull_request");
      assert.equal(url.searchParams.get("status"), "success");
      assert.equal(url.searchParams.get("per_page"), "1");
      value = {
        workflow_runs: [
          {
            id: 901,
            run_attempt: 2,
            head_sha: "a".repeat(40),
            created_at: "2026-12-03T00:00:00Z",
            html_url: "https://github.com/fixture/repo/actions/runs/901",
          },
        ],
      };
    } else {
      assert.equal(url.pathname, "/repos/fixture/repo/actions/runs/901/attempts/2/jobs");
      assert.equal(url.searchParams.get("per_page"), "30");
      assert.equal(url.searchParams.get("page"), "1");
      if (mode === "cost-error") return new Response("unavailable", { status: 404 });
      value = {
        jobs: [
          {
            name: "fmt-rust",
            conclusion: "success",
            labels: ["ubuntu-24.04"],
            created_at: "2026-12-03T00:00:00Z",
            started_at: "2026-12-03T00:01:00Z",
            completed_at: "2026-12-03T00:03:00Z",
          },
        ],
      };
    }
  } else {
    assert.equal(mode, "health");
    if (url.pathname === "/repos/fixture/repo/contents/.github/workflows")
      value = [{ path: ".github/workflows/example.yml" }];
    else {
      assert.ok(
        [
          "/repos/fixture/repo/actions/runs",
          "/repos/fixture/repo/actions/workflows/check.yml/runs",
        ].includes(url.pathname),
      );
      assert.ok(
        ["schedule", "push", "merge_group", "pull_request"].includes(
          url.searchParams.get("event") ?? "",
        ),
      );
      value = {
        workflow_runs:
          url.searchParams.get("event") === "schedule"
            ? [
                {
                  id: 902,
                  path: ".github/workflows/example.yml",
                  event: "schedule",
                  conclusion: "cancelled",
                  created_at: "2026-12-03T00:00:00Z",
                  updated_at: "2026-12-03T00:01:00Z",
                  html_url: "https://github.com/fixture/repo/actions/runs/902",
                },
              ]
            : [],
      };
    }
  }
  return Response.json(value);
};
