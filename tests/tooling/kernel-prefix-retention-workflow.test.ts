import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { parse } from "yaml";
import { restoreCiLibraryPaths } from "./support/ci-library-paths.ts";
import { readAutomationPrograms } from "./support/automation-source.ts";
import { restoreHistoryToolchainSelection } from "./support/frontend-case-reporting.ts";

type Step = { name?: string; uses?: string; if?: string; with?: Record<string, unknown> } & Record<
  string,
  unknown
>;
type Job = { "runs-on"?: string; steps?: Step[] } & Record<string, unknown>;

test("kernel observation retention preserves the original case-upload adjacency and refuses changes", () => {
  // The existing frontend-runner-pool suite authenticates this complete archived
  // workflow. These additional logical controls use the same original job.
  const before = parse(
    fs.readFileSync(
      new URL("./fixtures/frontend-runner-pool/pr-source-checks.before.yml.txt", import.meta.url),
      "utf8",
    ),
  ) as { jobs: Record<string, Job> };
  const after = parse(
    restoreCiLibraryPaths(
      readAutomationPrograms(
        new URL("../../.github/workflows/pr-source-checks.yml", import.meta.url),
        "utf8",
      ),
    ),
  ) as { jobs: Record<string, Job> };
  const original = before.jobs["ci-selection-tests"];
  const current = after.jobs["ci-selection-tests"];
  assert(original && current);
  const retained: Step = {
    name: "Retain complete kernel prefix unit observations",
    if: "${{ !cancelled() && steps.cases.outcome != 'skipped' }}",
    uses: "actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a",
    with: {
      name: "kernel-prefix-unit-${{ github.run_id }}-${{ github.run_attempt }}",
      path: "target/ci-evidence/kernel-prefix/",
      "if-no-files-found": "error",
      "retention-days": 14,
    },
  };
  const restore = (job: Job, required: boolean) => {
    assert.equal(job.steps?.filter((step) => step.name === retained.name).length, required ? 1 : 0);
    restoreHistoryToolchainSelection(job, original);
    job["runs-on"] = original["runs-on"];
    assert.deepEqual(job, original);
  };
  const observerPresent = fs.existsSync(
    new URL("./support/kernel-prefix-observation.ts", import.meta.url),
  );
  restore(structuredClone(current), observerPresent);
  const candidate = structuredClone(current);
  assert(candidate.steps);
  candidate.steps = candidate.steps.filter((step) => step.name !== retained.name);
  const upload = candidate.steps.findIndex(
    (step) => step.name === "Upload CI selection test cases",
  );
  assert(upload >= 0);
  candidate.steps.splice(upload + 1, 0, retained);
  restore(structuredClone(candidate), true);
  for (const mutate of [
    (job: Job) => job.steps!.splice(upload + 1, 1),
    (job: Job) => job.steps!.splice(upload + 2, 0, structuredClone(retained)),
    (job: Job) => {
      const step = job.steps!.splice(upload + 1, 1)[0];
      job.steps!.splice(upload, 0, step);
    },
    (job: Job) => {
      job.steps![upload + 1].if = "${{ success() }}";
    },
    (job: Job) => {
      job.steps![upload + 1].uses = "actions/upload-artifact@foreign";
    },
    (job: Job) => {
      job.steps![upload + 1].run = "node unreviewed.ts";
    },
    (job: Job) => {
      job.steps![upload + 1].with = { path: "target/" };
    },
    (job: Job) => {
      job.steps![upload + 1].name += " foreign";
    },
  ]) {
    const changed = structuredClone(candidate);
    mutate(changed);
    assert.throws(() => restore(changed, true), assert.AssertionError);
  }
});
