import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "yaml";
import {
  declarationEvidenceBefore,
  withoutDeclarationEvidence,
} from "./support/declaration-evidence-successor.ts";

type Step = Record<string, unknown> & {
  name?: string;
  env?: Record<string, string>;
  with?: Record<string, string | number>;
};
type Job = Record<string, unknown> & { steps: Step[]; "timeout-minutes": number };
const source = readFileSync(
  new URL("../../.github/workflows/pr-rust-products.yml", import.meta.url),
  "utf8",
);
const workflow = parse(source) as { jobs: Record<string, Job> };
const job = workflow.jobs["pr-rust-shard"]!;

await test("fallthrough partial process evidence survives cancellation without changing the job budget", () => {
  assert.equal(job["timeout-minutes"], 20);
  const cohort = job.steps.findIndex(
    (step) => step.name === "Build and run the affected Rust test cohort",
  );
  const upload = job.steps.findIndex(
    (step) => step.name === "Preserve declaration fallthrough process evidence",
  );
  assert(
    cohort >= 0 && upload === cohort + 1,
    "partial evidence is transported before later post-test collectors",
  );
  const step = job.steps[upload]!;
  assert.equal(step.if, "${{ always() && matrix.cohort == 'typechecker' }}");
  assert.equal(step.with!.path, job.steps[cohort]!.env!.VIZE_FALLTHROUGH_EVIDENCE + "/");
  assert.equal(step.with!["if-no-files-found"], "ignore");
  assert.equal(step.with!["retention-days"], 7);
  assert.match(
    String(step.with!.name),
    /\$\{\{ github.sha \}\}.*\$\{\{ github.run_id \}\}.*\$\{\{ github.run_attempt \}\}/u,
  );
});

await test("the evidence successor refuses missing, duplicated, moved and altered transport", () => {
  for (const mutate of [
    (steps: Step[]) =>
      steps.splice(
        steps.findIndex((step) => step.name?.startsWith("Preserve declaration")),
        1,
      ),
    (steps: Step[]) =>
      steps.push(
        structuredClone(steps.find((step) => step.name?.startsWith("Preserve declaration"))!),
      ),
    (steps: Step[]) =>
      steps.push(
        ...steps.splice(
          steps.findIndex((step) => step.name?.startsWith("Preserve declaration")),
          1,
        ),
      ),
    (steps: Step[]) => {
      steps.find((step) => step.name?.startsWith("Preserve declaration"))!.if = "${{ success() }}";
    },
    (steps: Step[]) => {
      steps.find((step) => step.name?.startsWith("Preserve declaration"))!.with!["retention-days"] =
        1;
    },
    (steps: Step[]) => {
      steps.find(
        (step) => step.name === "Build and run the affected Rust test cohort",
      )!.env!.VIZE_FALLTHROUGH_EVIDENCE = "/unreviewed";
    },
    (steps: Step[]) => {
      steps.find(
        (step) => step.name === "Build and run the affected Rust test cohort",
      )!.env!.UNREVIEWED = "1";
    },
  ]) {
    const changed = structuredClone(job);
    mutate(changed.steps);
    assert.throws(() => declarationEvidenceBefore(changed), assert.AssertionError);
  }
  const changed = structuredClone(job);
  const cohort = changed.steps.find(
    (step) => step.name === "Build and run the affected Rust test cohort",
  )!;
  cohort.run = "unreviewed command";
  const restored = declarationEvidenceBefore(changed) as Job;
  assert.equal(restored.steps.find((step) => step.name === cohort.name)!.run, "unreviewed command");
  assert.notDeepEqual(
    restored,
    declarationEvidenceBefore(job),
    "unrelated workload mutations survive for the frozen whole-job comparison",
  );
  for (const from of [
    "VIZE_FALLTHROUGH_EVIDENCE:",
    "Preserve declaration fallthrough process evidence",
    "retention-days: 7",
  ])
    assert.throws(
      () => withoutDeclarationEvidence(source.replace(from, from + "unreviewed")),
      assert.AssertionError,
    );
});
