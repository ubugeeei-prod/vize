import assert from "node:assert/strict";

const evidencePath = "${{ runner.temp }}/declaration-fallthrough-evidence";
const cohortName = "Build and run the affected Rust test cohort";
const upload = {
  name: "Preserve declaration fallthrough process evidence",
  if: "${{ always() && matrix.cohort == 'typechecker' }}",
  uses: "actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a",
  with: {
    name: "declaration-fallthrough-${{ github.sha }}-${{ github.run_id }}-${{ github.run_attempt }}",
    path: evidencePath + "/",
    "if-no-files-found": "ignore",
    "retention-days": 7,
  },
};

type Step = Record<string, unknown> & { name?: string; env?: Record<string, unknown> };

/** Reverse only the complete reviewed evidence transport, before historical whole-job checks. */
export function declarationEvidenceBefore(producer: Record<string, unknown>) {
  const original = structuredClone(producer);
  const steps = original.steps as Step[];
  assert(Array.isArray(steps));
  const cohorts = steps.flatMap((step, index) => (step.name === cohortName ? [index] : []));
  const uploads = steps.flatMap((step, index) => (step.name === upload.name ? [index] : []));
  assert.equal(cohorts.length, 1);
  assert.equal(uploads.length, 1);
  const index = cohorts[0]!;
  assert.equal(uploads[0], index + 1, "evidence immediately follows the original cohort");
  assert.deepEqual(steps[index + 1], upload, "the complete upload contract is authenticated");
  const env = steps[index]!.env;
  assert(env);
  assert.deepEqual(env, {
    VIZE_MOUNTED_RUNTIME_PRODUCER_EVIDENCE: "${{ runner.temp }}/mounted-runtime-producer-failures",
    VIZE_MOUNTED_RUNTIME_PRODUCER_EVIDENCE_FAILURES_ONLY: "1",
    VIZE_FALLTHROUGH_EVIDENCE: evidencePath,
  });
  assert(Reflect.deleteProperty(env, "VIZE_FALLTHROUGH_EVIDENCE"));
  steps.splice(index + 1, 1);
  return original;
}

const evidenceEnv = "          VIZE_FALLTHROUGH_EVIDENCE: " + evidencePath + "\n";
const evidenceUpload = [
  "      - name: " + upload.name,
  "        if: " + upload.if,
  "        uses: " + upload.uses,
  "        with:",
  "          name: " + upload.with.name,
  "          path: " + upload.with.path,
  "          if-no-files-found: ignore",
  "          retention-days: 7",
  "",
].join("\n");

/** Keep frozen text digests exact, including all unrelated comments and job bytes. */
export function withoutDeclarationEvidence(source: string): string {
  assert.equal(source.split(evidenceEnv).length, 2, "one exact evidence environment entry");
  assert.equal(source.split(evidenceUpload).length, 2, "one exact evidence upload step");
  const cohortRun =
    '        run: . "${{ env.VIZE_CI_FILES }}/build-and-run-the-affected-rust-test-cohort.sh"\n';
  assert(source.includes(evidenceEnv + cohortRun + evidenceUpload), "the transport stays adjacent");
  return source.replace(evidenceEnv, "").replace(evidenceUpload, "");
}
