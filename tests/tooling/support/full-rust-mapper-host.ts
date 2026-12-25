import { beforeRoleNames } from "../../../.x/support/role-move-source.ts";
import assert from "node:assert/strict";
import { parse } from "yaml";
import { readAutomationPrograms } from "./automation-source.ts";

type Step = {
  name?: string;
  uses?: string;
  if?: string;
  run?: string;
  with?: Record<string, unknown>;
};
type Workflow = { jobs: Record<string, { steps: Step[] }> };

export const mapperHostSetup = "Prepare the mandatory Content Mapper host";
export const mapperHostProof: Step = {
  name: "Retain the Content Mapper host proof",
  if: "${{ always() }}",
  uses: "actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a",
  with: {
    name: "full-rust-content-mapper-host-${{ github.sha }}-${{ github.run_id }}-${{ github.run_attempt }}",
    path: "${{ runner.temp }}/mq-content-mapper-host-proof/",
    "if-no-files-found": "error",
    "retention-days": 7,
  },
};

/** The program the merge queue's full profile runs for the same three cohorts. */
export function mergeQueueMapperHostProgram(): string {
  const queue = parse(
    readAutomationPrograms(".github", "workflows", "pr-rust-products.yml"),
  ) as Workflow;
  const run = queue.jobs["pr-rust-shard"].steps.find(
    (step) => step.name === "Prepare the mandatory full-profile Content Mapper host",
  )?.run;
  assert.ok(run, "the merge queue mapper host program is required");
  return run;
}

/** Remove the reviewed mapper host pair after checking each whole step and its position. */
export function restoreBeforeContentMapperHost(job: { steps: Step[] }): void {
  const setup = job.steps.findIndex((step) => step.name === mapperHostSetup);
  // A frozen job names its folders as before the role folders.
  const { run = "", ...step } = job.steps[setup] ?? {};
  assert.deepEqual(step, { name: mapperHostSetup });
  assert.equal(beforeRoleNames(run), beforeRoleNames(mergeQueueMapperHostProgram()));
  assert.equal(job.steps[setup - 1]?.name, "Install Pkl CLI and hydrate pinned native fixture");
  assert.equal(job.steps[setup + 1]?.name, "Install full-workspace nextest");
  job.steps.splice(setup, 1);
  const proof = job.steps.findIndex((step) => step.name === mapperHostProof.name);
  assert.deepEqual(job.steps[proof], mapperHostProof);
  assert.equal(job.steps[proof - 1]?.uses, "./.github/actions/upload-rust-full-workspace-results");
  assert.equal(job.steps[proof + 1]?.uses, "./.github/actions/retain-sfc-runtime");
  job.steps.splice(proof, 1);
}
