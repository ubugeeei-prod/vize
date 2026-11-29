import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { parse } from "yaml";

import { readAutomationPrograms } from "./support/automation-source.ts";
import {
  restoreMarquetteDocumentationEvidence,
  restoreMarquetteHistoryEvidence,
} from "./support/marquette-docs-workflow.ts";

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

function actualHistory(): Job {
  return (
    parse(readAutomationPrograms(".github/actions/test-js-packages-with-history/action.yml")) as {
      runs: Job;
    }
  ).runs;
}
const contexts = [
  { actual: actualJob, restore: restoreMarquetteDocumentationEvidence },
  { actual: actualHistory, restore: restoreMarquetteHistoryEvidence },
];

for (const { actual, restore } of contexts) {
  void test(`${actual.name}: exact evidence addition leaves every other field intact`, () => {
    const job = actual();
    const expected = structuredClone(job);
    expected.steps.splice(evidenceIndex(expected), 1);
    restore(job);
    assert.deepEqual(job, expected);
  });

  void test(`${actual.name}: missing, duplicate, moved and altered evidence steps refuse`, () => {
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
      const job = actual();
      mutate(job, evidenceIndex(job));
      assert.throws(() => restore(job));
    }
  });
}

void test("Marquette composite evidence survives prior failures only in its owning partitions", () => {
  const job = actualHistory();
  const evidence = job.steps[evidenceIndex(job)]!;
  assert.ok(evidence.if);
  for (const partition of ["all", "ui", "builders", "oxlint", "original-project"]) {
    for (const prior of ["success", "failure", "cancelled", "skipped"]) {
      const enabled = runInNewContext(evidence.if.slice(3, -3), {
        inputs: { partition },
        job: { status: prior },
        always: () => true,
      });
      assert.equal(enabled, partition === "all" || partition === "ui", `${partition}/${prior}`);
    }
  }
});
