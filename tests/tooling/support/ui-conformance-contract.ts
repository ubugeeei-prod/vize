import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withoutGeneratedHeader } from "../../../tools/support/ci/generated-header.ts";
import { uiConformancePhases } from "../../../.github/actions/test-js-packages-with-history/native-fault-evidence.ts";

type Job = { steps?: Array<{ name?: string; run?: string; if?: string }> };

/** Preserve the original two required commands through their closed observer
 * delegation. The returned shell spellings keep the trusted-main comparison. */
export function requiredUiConformance(job: Job, phases: unknown = uiConformancePhases): string[] {
  const selected = job.steps?.filter((step) => step.name === "Check UI package conformance");
  assert.ok(selected);
  assert.equal(selected.length, 1);
  const alias = '. "${{ env.VIZE_CI_FILES }}/activate-ui-patina-input-evidence-and-check.sh"';
  const commands =
    "node npm/ui/scripts/source-quality/evidence-activation.ts\nnode .github/actions/test-js-packages-with-history/native-fault-evidence.ts --ui-conformance\n";
  assert.equal(
    withoutGeneratedHeader(
      readFileSync(
        new URL(
          "../../../.github/scripts/workflows/pr-js-checks/activate-ui-patina-input-evidence-and-check.sh",
          import.meta.url,
        ),
        "utf8",
      ),
      "hash",
    ),
    "#!/usr/bin/env bash\n" + commands,
  );
  // The owning materializer expands precisely this canonical shell body in CI.
  // Both representations must retain exactly the same closed commands and scope.
  assert.deepEqual(selected[0], {
    name: "Check UI package conformance",
    if: "${{ inputs.run-js && matrix.surface == 'ui' && fromJSON(inputs.js-plan).conformance.ui }}",
    run: selected[0]?.run === alias ? alias : commands,
    env: { VIZE_PATINA_FAILURE_EVIDENCE_DIR: "${{ runner.temp }}/ui-patina-failure-inputs" },
  });
  assert.deepEqual(phases, [
    { name: "native-build", command: ["vp", "run", "--filter", "./npm/native", "build:ci"] },
    { name: "ui-check", command: ["vp", "run", "--filter", "./npm/ui", "check"] },
  ]);
  return ["vp run --filter './npm/native' build:ci", "vp run --filter './npm/ui' check"];
}
