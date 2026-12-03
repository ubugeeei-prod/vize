import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { readAutomationPrograms, workflowProgram } from "./support/automation-source.ts";

const sha = "a".repeat(40);
const auditUrl = new URL("../../.github/workflows/level-deletion-readiness.yml", import.meta.url);

void test("the differential publisher retains the source-run bundle separately from census output", () => {
  const workflow = readAutomationPrograms(
    new URL("../../.github/workflows/real-project-matrix-differential.yml", import.meta.url),
  );
  assert.match(
    workflow,
    /node census-tool\/tests\/differential\/native-acceptance\.ts\s+--out real-project-differential\/acceptance real-project-differential/,
  );
  assert.match(
    workflow,
    /node census-tool\/tests\/differential\/deletion-evidence\.ts T2 "\$RUNNER_TEMP\/matrix-run\.json" real-project-differential "\$RUNNER_TEMP\/davinci-deletion-evidence"/,
  );
  assert.match(
    workflow,
    /name: davinci-deletion-evidence\n\s+path:.*runner\.temp.*davinci-deletion-evidence\n\s+if-no-files-found: error\n\s+retention-days: 90/,
  );
  assert.match(workflow, /name: real-project-differential\n\s+path: real-project-differential/);
});

void test("the audit retains its old source workflow and separately authenticates publisher downloads", () => {
  const workflow = readAutomationPrograms(auditUrl);
  const script = fs.readFileSync(
    new URL(
      "../../.github/scripts/workflows/level-deletion-readiness/download-exact-sha-differential-evidence.sh",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(workflow, /test -z "\$\{EVIDENCE_RUN_ID:-\}"/);
  assert.match(script, /test -z "\$\{EVIDENCE_RUN_ID:-\}"/);
  assert.match(script, /EVIDENCE_RUN_ID="\$DIFFERENTIAL_RUN_ID"/);
  assert.match(script, /\[\[ "\$EVIDENCE_RUN_ID" =~ \^\[0-9\]\+\$ \]\]/);
  for (const name of ["check-evidence-run.jq", "check-differential-run.jq"]) {
    assert.match(
      workflowProgram("level-deletion-readiness", workflow, name),
      /\.head_sha == \$sha/,
    );
  }
  assert.match(script, /gh run download "\$EVIDENCE_RUN_ID" --name davinci-deletion-evidence/);
  assert.match(workflow, /inputs\.evidence_run_id != '' \|\| inputs\.differential_run_id != ''/);
  assert.doesNotMatch(
    fs.readFileSync(auditUrl, "utf8"),
    /^  (schedule|push|pull_request|merge_group):/m,
  );
});

void test("the real jq predicates reject wrong heads, workflows, events and failed publishers", () => {
  const directory = new URL(
    "../../.github/scripts/workflows/level-deletion-readiness/",
    import.meta.url,
  );
  for (const [name, workflow, event] of [
    ["check-evidence-run.jq", ".github/workflows/real-project-matrix.yml", "schedule"],
    [
      "check-differential-run.jq",
      ".github/workflows/real-project-matrix-differential.yml",
      "workflow_run",
    ],
  ]) {
    const accepted = { head_sha: sha, conclusion: "success", path: workflow, event };
    const evaluate = (value: object) => {
      const result = spawnSync(
        "jq",
        ["-e", "--arg", "sha", sha, "-f", fileURLToPath(new URL(name, directory))],
        { input: JSON.stringify(value), encoding: "utf8", timeout: 10_000 },
      );
      assert.equal(result.error, undefined);
      assert.equal(result.signal, null);
      return result.status;
    };
    assert.equal(evaluate(accepted), 0);
    assert.equal(evaluate({ ...accepted, event: "workflow_dispatch" }), 0);
    for (const change of [
      { head_sha: "b".repeat(40) },
      { conclusion: "failure" },
      { conclusion: "cancelled" },
      { path: ".github/workflows/check.yml" },
      { event: "pull_request" },
    ])
      assert.equal(evaluate({ ...accepted, ...change }), 1);
  }
});
