import { readAutomationPrograms } from "./automation-source.ts";
import assert from "node:assert/strict";
import { parse } from "yaml";
import { requireSourceJobResult, requireComposedGate } from "./composed-report-contract.ts";

/** Every selected native lane must execute its action and reach the required report. */
export function assertNativeRuntimeHook(lane: string, action: string) {
  const workflow = parse(
    readAutomationPrograms(
      new URL("../../../.github/workflows/pr-source-checks.yml", import.meta.url),
      "utf8",
    ),
  );
  assert.equal(
    workflow.jobs["pr-source-plan"].outputs["native-runtime-matrix"],
    "${{ steps.plan.outputs.native-runtime-matrix }}",
  );
  const runtime = workflow.jobs["pr-native-runtime"];
  assert.equal(runtime.needs, "pr-source-plan");
  assert.equal(runtime.if, undefined);
  assert.equal(runtime["continue-on-error"], undefined);
  assert.equal(
    runtime.strategy.matrix,
    "${{ fromJSON(needs.pr-source-plan.outputs.native-runtime-matrix) }}",
  );
  const hooks = runtime.steps.filter(
    (step: { uses?: string }) => step.uses === `./.github/actions/${action}`,
  );
  assert.equal(hooks.length, 1, action);
  assert.equal(hooks[0].if, `\${{ matrix.lane == '${lane}' }}`, action);
  assert.equal(hooks[0]["continue-on-error"], undefined, action);
  requireSourceJobResult(workflow, "pr-native-runtime");
  requireComposedGate(
    parse(
      readAutomationPrograms(
        new URL("../../../.github/workflows/check.yml", import.meta.url),
        "utf8",
      ),
    ),
  );
}
