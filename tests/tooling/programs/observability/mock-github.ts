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
    assert.ok(
      ["health", "health-attempt", "health-attempt-missing", "health-attempt-invalid"].includes(
        mode ?? "",
      ),
    );
    if (url.pathname === "/repos/fixture/repo/contents/.github/workflows")
      value = [{ path: ".github/workflows/example.yml" }];
    else if (url.pathname.endsWith("/jobs")) {
      assert.notEqual(mode, "health");
      assert.equal(url.searchParams.get("per_page"), "30");
      const job = (name: string, conclusion: string, step?: string) => ({
        name,
        conclusion,
        labels: ["ubuntu-24.04"],
        created_at: "2026-12-03T00:00:00Z",
        started_at: "2026-12-03T00:00:01Z",
        completed_at: "2026-12-03T00:01:00Z",
        steps: step ? [{ name: step, conclusion }] : [],
      });
      if (url.pathname === "/repos/fixture/repo/actions/runs/902/jobs") {
        // A rerun advanced after the list response. This is a real successful
        // HTTP response, but it belongs to attempt3 rather than captured2.
        assert.equal(url.searchParams.get("filter"), "latest");
        value = { jobs: [job("newer-attempt", "failure", "Latest failure")] };
      } else {
        assert.equal(url.pathname, "/repos/fixture/repo/actions/runs/902/attempts/2/jobs");
        assert.equal(url.searchParams.has("filter"), false);
        if (mode === "health-attempt-missing") return new Response("unavailable", { status: 404 });
        const page = url.searchParams.get("page");
        assert.ok(page === "1" || page === "2");
        value = {
          jobs:
            page === "1"
              ? [
                  job("original-failure", "failure", "Original step"),
                  ...Array.from({ length: 29 }, (_, i) => job(`passing-${i}`, "success")),
                ]
              : [job("original-timeout", "timed_out")],
        };
      }
    } else {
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
                  run_attempt: mode === "health-attempt-invalid" ? 0 : mode === "health" ? 1 : 2,
                  path: ".github/workflows/example.yml",
                  event: "schedule",
                  conclusion: mode === "health" ? "cancelled" : "failure",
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
