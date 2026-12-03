import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parse } from "yaml";
import { verifyWorkflowStage } from "./support/workflow-stage.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function record(value: unknown): Record<string, unknown> {
  assert(isRecord(value));
  return value;
}

test("the upstream product prelude enforces both finite staging budgets", () => {
  const workflow: unknown = parse(
    readFileSync(
      new URL("../../.github/workflows/07-upstream-style-products.yml", import.meta.url),
      "utf8",
    ),
  );
  const job = record(record(record(workflow).jobs).products);
  assert(Array.isArray(job.steps));
  const checkout = record(job.steps[0]);
  const stage = record(job.steps[1]);
  verifyWorkflowStage("07-upstream-style-products", checkout, stage);
  for (const invalid of [undefined, 0, 1, 4, "3", "${{ inputs.timeout }}"]) {
    assert.throws(() =>
      verifyWorkflowStage(
        "07-upstream-style-products",
        { ...checkout, "timeout-minutes": invalid },
        stage,
      ),
    );
  }
  for (const invalid of [undefined, 0, 2, "1", "${{ inputs.timeout }}"]) {
    assert.throws(() =>
      verifyWorkflowStage("07-upstream-style-products", checkout, {
        ...stage,
        "timeout-minutes": invalid,
      }),
    );
  }
});
