import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parse } from "yaml";
import { jobContracts } from "../../tools/support/compat/github/qualified-job-contracts.ts";
import { qualifiedWorkflowFromUnknown } from "../../tools/support/compat/github/qualified-workflow-source.ts";

test("the exact source graph crosses a runtime-checked YAML boundary", () => {
  for (const file of Object.keys(jobContracts)) {
    const raw: unknown = parse(readFileSync(new URL(`../../${file}`, import.meta.url), "utf8"));
    assert.deepEqual(
      Object.keys(qualifiedWorkflowFromUnknown(raw).jobs).sort(),
      Object.keys(jobContracts[file]).sort(),
    );
  }
  assert.deepEqual(
    qualifiedWorkflowFromUnknown({
      jobs: {
        known: {
          strategy: { matrix: "${{ fromJSON(needs.plan.outputs.matrix) }}" },
          with: { enabled: true },
        },
      },
      on: { workflow_call: null },
    }).jobs.known.strategy?.matrix,
    "${{ fromJSON(needs.plan.outputs.matrix) }}",
  );
});

test("malformed source job and input types cannot enter the qualification planner", () => {
  for (const value of [null, [], { jobs: [] }, { jobs: { known: null } }])
    assert.throws(() => qualifiedWorkflowFromUnknown(value));
  for (const job of [
    { name: 1 },
    { if: true },
    { uses: [] },
    { needs: false },
    { needs: [1] },
    { strategy: [] },
    { with: [] },
    { outputs: { digest: 1 } },
  ])
    assert.throws(() => qualifiedWorkflowFromUnknown({ jobs: { known: job } }));
  for (const input of [{ type: 1 }, { required: "false" }, null])
    assert.throws(() =>
      qualifiedWorkflowFromUnknown({
        jobs: {},
        on: { workflow_call: { inputs: { known: input } } },
      }),
    );
});
