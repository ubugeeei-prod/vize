import assert from "node:assert/strict";

/** Verify the later host addition before restoring the complete original job. */
export function restoreBeforePinnedBunHost(job: { steps: unknown[] }): void {
  assert.deepEqual(job.steps.pop(), {
    name: "Test the oldest and newest pinned Bun hosts",
    if: "${{ !cancelled() && matrix.group == 'builders' && hashFiles('npm/native/*.node') != '' }}",
    uses: "./.github/actions/test-bun-host",
  });
}

export const runtimeStep = {
  name: "Provision the locked Full Rust native runtime",
  run: "node tools/support/compat/github/full-rust-runtime.ts",
};

export function restoreBeforeRuntimeProvisioning(job: { steps: { name?: string }[] }) {
  const matches = job.steps.flatMap((step, index) =>
    step.name === runtimeStep.name ? [index] : [],
  );
  assert.equal(matches.length, 1, "exactly one reviewed native runtime step is required");
  const index = matches[0];
  assert.deepEqual(job.steps[index], runtimeStep);
  assert.equal(job.steps[index - 1]?.name, "Install full-workspace nextest");
  assert.equal(
    job.steps[index + 1]?.name,
    "Run the original test profile for same-source comparison",
  );
  job.steps.splice(index, 1);
}
