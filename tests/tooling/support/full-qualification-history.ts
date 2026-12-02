import assert from "node:assert/strict";
import { jobContracts } from "../../../tools/support/compat/github/qualified-job-contracts.ts";

type Step = { name?: string; uses?: string; with?: Record<string, unknown> };
type Job = { if?: string; with?: Record<string, unknown>; steps?: Step[] };
const flag = "${{ inputs.retirement-full }}";
const fullJobs = jobContracts[".github/workflows/full-qualification.yml"];

/** Reverse only authenticated retirement additions on a cloned historical job. */
export function restoreRetirementFullJob(id: string, job: Job): number {
  const original = fullJobs[id];
  assert.ok(original, `unknown historical full job: ${id}`);
  let restored = 0;
  if (original.condition) {
    const full = "github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'";
    assert.equal(job.if, original.condition.replace(full, `${full} || inputs.retirement-full`));
    job.if = original.condition;
    restored += 1;
  }
  if (id === "nuxt-module-qualification") {
    assert.deepEqual(job.with, {
      "retirement-full": flag,
      "qualification-namespace": "${{ inputs.retirement-full && '-retirement-full' || '' }}",
    });
    delete job.with;
    restored += 2;
  }
  if (id === "full-source-cli") {
    assert.deepEqual(job.with, {
      "qualification-namespace": "${{ inputs.retirement-full && '-retirement-full' || '' }}",
    });
    delete job.with;
    restored += 1;
  }
  if (id === "test-scripts") {
    const workers =
      job.steps?.filter((step) => step.uses === "./.github/actions/test-full-tooling") ?? [];
    assert.equal(workers.length, 1);
    assert.deepEqual(workers[0].with, {
      producer: "${{ toJSON(needs.full-source-cli.outputs) }}",
      shard: "${{ matrix.index }}",
      total: "${{ matrix.total }}",
      "qualification-namespace": "${{ inputs.retirement-full && '-retirement-full' || '' }}",
    });
    workers[0].with = {
      producer: "${{ toJSON(needs.full-source-cli.outputs) }}",
      shard: "${{ matrix.index }}",
      total: "${{ matrix.total }}",
    };
    restored += 1;
  }
  if (id === "rust-native-differential") {
    const matches =
      job.steps?.filter(
        (step) => step.uses === "./.github/actions/test-rust-workspace-differential",
      ) ?? [];
    assert.equal(matches.length, 1);
    assert.deepEqual(matches[0].with, {
      "workspace-already-tested": "true",
      "retirement-full": flag,
    });
    matches[0].with = { "workspace-already-tested": "true" };
    restored += 1;
  }
  if (id === "differential-acceptance") {
    const matches =
      job.steps?.filter((step) => step.name === "Download product runner evidence") ?? [];
    assert.equal(matches.length, 1);
    assert.equal(
      matches[0].with?.pattern,
      "formatter-api-corpus-${{ github.run_id }}-${{ github.run_attempt }}-${{ inputs.retirement-full && 'test-scripts-*' || '*' }}",
    );
    matches[0].with!.pattern =
      "formatter-api-corpus-${{ github.run_id }}-${{ github.run_attempt }}-*";
    restored += 1;
  }
  return restored;
}

/** Historical hashes still authenticate every producer field after these exact additions. */
export function restoreRetirementFullJobs(jobs: Record<string, Job>): number {
  assert.deepEqual(Object.keys(jobs).sort(), Object.keys(fullJobs).sort());
  return Object.entries(jobs).reduce(
    (count, [id, job]) => count + restoreRetirementFullJob(id, job),
    0,
  );
}
