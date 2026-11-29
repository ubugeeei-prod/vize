/** Preserve the existing UI check command while admitting only the private custody flag. */
export const uiCheckEvidenceTask = {
  command: "node ./scripts/package-tasks.cjs check",
  env: ["VIZE_PATINA_FAILURE_EVIDENCE_DIR"],
};
