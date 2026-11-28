import assert from "node:assert/strict";
import { test } from "node:test";
import { parse } from "yaml";

import { readAutomationPrograms } from "./support/automation-source.ts";
import { restoreMarquetteDocumentationEvidence } from "./support/marquette-docs-workflow.ts";

interface Step {
  name?: string;
  uses?: string;
  if?: string;
  with?: Record<string, unknown>;
}
interface Job {
  steps: Step[];
}
function actualJob(): Job {
  const workflow = parse(readAutomationPrograms(".github/workflows/full-qualification.yml")) as {
    jobs: Record<string, Job>;
  };
  const job = workflow.jobs["build-js-packages"];
  assert.ok(job);
  return job;
}
function evidenceIndex(job: Job): number {
  const index = job.steps.findIndex(
    (step) => step.name === "Preserve executable Marquette documentation evidence",
  );
  assert.ok(index >= 0);
  return index;
}

void test("the actual complete evidence addition is removed without changing any other job field", () => {
  const job = actualJob();
  const expected = structuredClone(job);
  expected.steps.splice(evidenceIndex(expected), 1);
  restoreMarquetteDocumentationEvidence(job);
  assert.deepEqual(job, expected);
});

void test("missing, duplicate, moved and altered evidence steps cannot be normalized away", () => {
  const mutations: ((job: Job, index: number) => void)[] = [
    (job, index) => {
      job.steps.splice(index, 1);
    },
    (job, index) => {
      job.steps.push(structuredClone(job.steps[index]!));
    },
    (job, index) => {
      job.steps.push(job.steps.splice(index, 1)[0]!);
    },
    (job, index) => {
      job.steps[index]!.with!["retention-days"] = 13;
    },
    (job, index) => {
      job.steps[index]!.with!.path = "target/unrelated/**";
    },
    (job, index) => {
      job.steps[index]!.uses = "actions/upload-artifact@main";
    },
    (job, index) => {
      delete job.steps[index]!.if;
    },
    (job, index) => {
      job.steps[index - 1]!.name = "Different producer";
    },
    (job, index) => {
      job.steps[index + 1]!.name = "Different staging";
    },
  ];
  for (const mutate of mutations) {
    const job = actualJob();
    mutate(job, evidenceIndex(job));
    assert.throws(() => restoreMarquetteDocumentationEvidence(job));
  }
});
