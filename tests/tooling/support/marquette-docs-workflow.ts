import assert from "node:assert/strict";

const evidenceStep = {
  name: "Preserve executable Marquette documentation evidence",
  if: "${{ always() }}",
  uses: "actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a",
  with: {
    name: "marquette-docs-${{ github.sha }}-${{ github.run_attempt }}-${{ github.job }}-build",
    path: "target/marquette-docs-evidence/**",
    "if-no-files-found": "warn",
    "retention-days": 14,
  },
};

/** Admit only the complete reviewed addition before checking the unchanged original job hash. */
export function restoreMarquetteDocumentationEvidence<T extends { name?: string }>(job: {
  steps: T[];
}): void {
  const indexes = job.steps.flatMap((step, index) =>
    step.name === evidenceStep.name ? [index] : [],
  );
  assert.equal(indexes.length, 1, "Exactly one reviewed Marquette evidence step is required");
  const index = indexes[0];
  assert.ok(index !== undefined);
  assert.deepEqual(job.steps[index], evidenceStep);
  assert.equal(job.steps[index - 1]?.name, "Build JS packages");
  assert.equal(job.steps[index + 1]?.name, "Stage shared JS build artifacts");
  job.steps.splice(index, 1);
}
