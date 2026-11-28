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

function restoreEvidence<T extends { name?: string }>(
  job: { steps: T[] },
  expected: typeof evidenceStep,
  previous: string,
  next: string,
): void {
  const indexes = job.steps.flatMap((step, index) =>
    step.name === evidenceStep.name ? [index] : [],
  );
  assert.equal(indexes.length, 1, "Exactly one reviewed Marquette evidence step is required");
  const index = indexes[0];
  assert.ok(index !== undefined);
  assert.deepEqual(job.steps[index], expected);
  assert.equal(job.steps[index - 1]?.name, previous);
  assert.equal(job.steps[index + 1]?.name, next);
  job.steps.splice(index, 1);
}

/** Admit only the complete reviewed addition before checking the unchanged original job hash. */
export function restoreMarquetteDocumentationEvidence<T extends { name?: string }>(job: {
  steps: T[];
}): void {
  restoreEvidence(job, evidenceStep, "Build JS packages", "Stage shared JS build artifacts");
}

/** Keep all ten original composite steps and their existing failure-path checks intact. */
export function restoreMarquetteHistoryEvidence<T extends { name?: string }>(job: {
  steps: T[];
}): void {
  restoreEvidence(
    job,
    {
      ...evidenceStep,
      if: "${{ always() && (inputs.partition == 'all' || inputs.partition == 'ui') }}",
      with: {
        ...evidenceStep.with,
        name: "marquette-docs-${{ github.sha }}-${{ github.run_attempt }}-${{ github.job }}-${{ inputs.partition }}",
      },
    },
    "Preserve public native formatter evidence",
    "Preserve original template style fix observations",
  );
}
