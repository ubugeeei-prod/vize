import assert from "node:assert/strict";
import { test } from "node:test";
import { parse } from "yaml";
import { readAutomationPrograms } from "./support/automation-source.ts";
import {
  mapperHostProof,
  mapperHostSetup,
  restoreBeforeContentMapperHost,
} from "./support/full-rust-mapper-host.ts";

type Step = { name?: string; uses?: string; if?: string; run?: string };
type Job = { env?: Record<string, string>; steps: Step[] };
const workspace = (
  parse(readAutomationPrograms(".github", "workflows", "full-qualification.yml")) as {
    jobs: Record<string, Job>;
  }
).jobs["full-rust-workspace"];

test("the nightly workspace run has the mapper host its required cohorts fail closed without", () => {
  // The projection, memo and attribute-boundary cohorts panic when this is set and no host is.
  assert.equal(workspace.env?.VIZE_TEST_REQUIRE_TSGO, "1");
  const names = workspace.steps.map((step) => step.name);
  const setup = names.indexOf(mapperHostSetup);
  assert.ok(setup >= 0);
  assert.equal(workspace.steps[setup].if, undefined);
  assert.ok(setup < names.indexOf("Run and inventory every workspace test and doctest"));
  assert.ok(setup < names.indexOf("Run the original test profile for same-source comparison"));
  for (const cohort of ["PROJECTION", "MEMO", "RECOVERED_ATTRIBUTE"])
    assert.ok(workspace.steps[setup].run?.includes(`VIZE_TEST_${cohort}_CONTENT_MAPPER_TSGO=`));
  const restored = structuredClone(workspace);
  restoreBeforeContentMapperHost(restored);
  assert.equal(restored.steps.length, workspace.steps.length - 2);
});

test("the reviewed mapper host pair rejects missing, moved and altered steps", () => {
  const index = (job: Job, name: string | undefined) =>
    job.steps.findIndex((step) => step.name === name);
  for (const mutate of [
    (job: Job) => job.steps.splice(index(job, mapperHostSetup), 1),
    (job: Job) => job.steps.push(...job.steps.splice(index(job, mapperHostSetup), 1)),
    (job: Job) => (job.steps[index(job, mapperHostSetup)].run = "node unreviewed-host.ts"),
    (job: Job) => (job.steps[index(job, mapperHostSetup)].if = "${{ false }}"),
    (job: Job) => job.steps.splice(index(job, mapperHostProof.name), 1),
    (job: Job) => (job.steps[index(job, mapperHostProof.name)].if = "${{ success() }}"),
  ]) {
    const changed = structuredClone(workspace);
    mutate(changed);
    assert.throws(() => restoreBeforeContentMapperHost(changed), assert.AssertionError);
  }
});
