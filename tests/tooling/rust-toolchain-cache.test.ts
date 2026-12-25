import assert from "node:assert/strict";
import { test } from "node:test";
import { parse } from "yaml";

import { readAutomationPrograms } from "./support/automation-source.ts";

type Step = {
  uses?: string;
  if?: string;
  env?: Record<string, string>;
  with?: Record<string, string>;
};
type Action = { inputs: Record<string, { default?: string }>; runs: { steps: Step[] } };
type Workflow = { jobs: Record<string, { if?: string; steps?: Step[] }> };

const read = <T>(file: string) => parse(readAutomationPrograms(file)) as T;
const cache = "./.github/actions/cache-rust-toolchain";
const consumers = [
  ".github/actions/test-affected-tooling/action.yml",
  ".github/actions/test-full-tooling/action.yml",
  ".github/actions/check-vize-apps/action.yml",
  ".github/actions/check-wasm-release/action.yml",
];

void test("pull requests only restore the toolchain the trusted seed saves", () => {
  const action = read<Action>(".github/actions/cache-rust-toolchain/action.yml");
  assert.equal(action.inputs.save?.default, "false");
  const [resolve, restore, install, save] = action.runs.steps;
  assert.equal(resolve?.if, "${{ runner.os == 'Linux' && runner.arch == 'X64' }}");
  assert.equal(resolve?.env?.SAVE_REQUESTED, "${{ inputs.save }}");
  assert.equal(restore?.uses?.startsWith("actions/cache/restore@"), true);
  assert.equal(restore?.with?.["lookup-only"], "${{ steps.toolchain.outputs.save }}");
  assert.match(restore?.with?.key ?? "", /hashFiles\('rust-toolchain\.toml'\)/u);
  assert.equal(
    install?.if,
    "${{ steps.toolchain.outputs.save == 'true' && steps.restore.outputs.cache-hit != 'true' }}",
  );
  assert.equal(save?.uses?.startsWith("actions/cache/save@"), true);
  assert.equal(save?.if, "${{ steps.install.outcome == 'success' }}");
  assert.deepEqual(save?.with, { path: restore?.with?.path, key: restore?.with?.key });

  const seed = read<Workflow>(".github/workflows/rust-pr-target-seed.yml");
  const savers = Object.entries(seed.jobs).filter(([, job]) =>
    (job.steps ?? []).some((step) => step.uses === cache),
  );
  assert.deepEqual(
    savers.map(([name]) => name),
    ["seed-rust-toolchain"],
  );
  const job = savers[0]![1];
  assert.deepEqual(job.steps?.find((step) => step.uses === cache)?.with, { save: "true" });
  assert.match(job.if ?? "", /github\.ref == 'refs\/heads\/main'/u);
});

void test("each consumer restores the toolchain right before dtolnay installs it", () => {
  for (const file of consumers) {
    const steps = read<Action>(file).runs.steps;
    const install = steps.findIndex((step) => step.uses?.startsWith("dtolnay/rust-toolchain@"));
    assert.ok(install > 0, file);
    assert.deepEqual(steps[install - 1], { uses: cache }, file);
    assert.equal(steps.filter((step) => step.uses === cache).length, 1, file);
  }
});
