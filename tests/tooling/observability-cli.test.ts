import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const cost = "tools/ci/commands/ci-cost.ts";
const health = "tools/ci/commands/workflow-health.ts";
const mock = join(root, "tests/tooling/programs/observability/mock-github.ts");

function invoke(command: string, scenario: string, args: string[] = []) {
  const directory = mkdtempSync(join(tmpdir(), "vize-report-cli-"));
  const trace = join(directory, "requests.jsonl");
  try {
    const result = spawnSync(process.execPath, ["--import", mock, join(root, command), ...args], {
      cwd: root,
      env: {
        ...process.env,
        GITHUB_REPOSITORY: "fixture/repo",
        GH_TOKEN: "fixture-not-a-token",
        GITHUB_STEP_SUMMARY: "",
        GITHUB_RUN_ID: "",
        SRE_REPORT_TRACE: trace,
        SRE_REPORT_SCENARIO: scenario,
      },
      encoding: "utf8",
      timeout: 15_000,
    });
    const requests = existsSync(trace) ? readFileSync(trace, "utf8").trim() : "";
    return {
      ...result,
      requests: requests
        ? requests
            .split("\n")
            .map((line) => JSON.parse(line) as { path: string; query: string; method: string })
        : [],
    };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("cost CLI samples the immutable attempt and emits its source receipt", () => {
  const result = invoke(cost, "cost", ["--events", "pull_request", "--runs", "1"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /fmt-rust/);
  assert.ok(result.stdout.includes("a".repeat(40)));
  assert.match(result.stdout, /901 \/ 2/);
  assert.match(result.stdout, /runs\/901\/attempts\/2/);
  assert.equal(result.requests.length, 2);
  assert.equal(result.requests[1]!.path, "/repos/fixture/repo/actions/runs/901/attempts/2/jobs");
});

test("cost CLI refuses an unavailable attempt page without printing a partial cost report", () => {
  const result = invoke(cost, "cost-error", ["--events", "pull_request", "--runs", "1"]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /GitHub 404/);
  assert.equal(result.stdout, "");
});

test("health CLI keeps undecided schedules unknown without issue mutations", () => {
  const result = invoke(health, "health");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /example\.yml/);
  assert.match(result.stdout, /unknown/i);
  assert.equal(result.requests.length, 5);
  assert.ok(
    result.requests.every(({ path, method }) => method === "GET" && !path.includes("/issues")),
  );
});
