import assert from "node:assert/strict";
import { createHash } from "node:crypto";

type Step = { name?: string; run?: string } & Record<string, unknown>;

const select = '. "${{ env.VIZE_CI_FILES }}/select-davinci-resource-budget-changes.sh"';
const ratchet = '. "${{ env.VIZE_CI_FILES }}/no-resource-ceiling-is-loosened-against-the-base.sh"';
const expandedPrograms = new Map([
  ["41d43162c1fc4bda244f47bb92452e7187a1671f46b64e6c17ae33c1a6899cc9", select],
  ["28f471df34eba5fe69abac13d3c4dcd88fabddbf9a03d02367f40445ba9197b8", ratchet],
]);

export function restoreResourceBudgetCheck(job: { steps?: Step[] }) {
  const steps = job.steps;
  assert(steps);
  const index = steps.findIndex((step) => step.name === "Guard legacy crate deletion") + 1;
  assert.ok(index > 0);
  assert.equal(steps[index + 4]?.name, "Check Davinci source inventories");
  const base = {
    BASE_SHA: "${{ github.event.pull_request.base.sha || github.event.merge_group.base_sha }}",
  };
  const selected = "${{ steps.resource-budgets.outputs.changed == 'true' }}";
  const reviewed = steps.slice(index, index + 4).map((step) => {
    if (step.run === undefined) return step;
    const hash = createHash("sha256").update(step.run).digest("hex");
    return { ...step, run: expandedPrograms.get(hash) ?? step.run };
  });
  assert.deepEqual(reviewed, [
    {
      name: "Select Davinci resource budget changes",
      id: "resource-budgets",
      if: "${{ github.event_name == 'pull_request' || github.event_name == 'merge_group' }}",
      env: base,
      run: select,
    },
    {
      uses: "dtolnay/rust-toolchain@d1031067263f94b142dd6c0ce24c5eb9d02d52a0",
      with: { toolchain: "stable" },
      if: selected,
    },
    { uses: "./.github/actions/setup-rust-script", if: selected },
    {
      name: "No resource ceiling is loosened against the base",
      if: selected,
      env: base,
      run: ratchet,
    },
  ]);
  steps.splice(index, 4);
}
