import assert from "node:assert/strict";
import { createHash } from "node:crypto";

type Step = {
  name?: string;
  uses?: string;
  if?: string;
  env?: Record<string, unknown>;
  with?: Record<string, unknown>;
} & Record<string, unknown>;
type Job = {
  needs?: string | string[];
  if?: string;
  outputs?: Record<string, unknown>;
  steps?: Step[];
  with?: Record<string, unknown>;
};
const full = "github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'";
const flag = "needs.iteration-plan.outputs.retirement-full == 'true'";
const fullOnly = `\${{ ${full} }}`;
const fullRetirement = `\${{ ${full} || ${flag} }}`;
const plannerNeeds = new Set([
  "fmt-rust",
  "check-js",
  "instruction-counts",
  "level-dependency-direction",
  "pr-source-checks",
  "nix-flake",
  "vue-parity",
  "coverage",
  "source-coverage",
  "semver-checks",
  "full-qualification",
]);
const guard = {
  name: "Guard legacy crate deletion",
  if: "${{ github.event_name == 'pull_request' || github.event_name == 'merge_group' }}",
  env: {
    GH_TOKEN: "${{ github.token }}",
    BASE_SHA: "${{ github.event.pull_request.base.sha || github.event.merge_group.base_sha }}",
    CANDIDATE_SHA: "${{ github.event.pull_request.head.sha || github.event.merge_group.head_sha }}",
  },
  run: "vp node tools/support/compat/davinci/legacy-deletion-guard.ts",
};
// Full compiled metadata for each approved new step, including selectors, pins,
// pre-run dependency filters, exact source bindings and retained artifact name.
const stepDigests = [
  "e125739d587e652835fa257234e362bb8c54e953c5da5cedf5adfd53ffdb2c7b",
  "133accb2a7ab8282977d0501bc118be01078270721dc34b2bf6a90cadf70709c",
  "b59b082dfcd44c96037cd1c0989324315ac58ca38e653d529e740a08f94a9980",
  "5319eb5d1c423b7ed1bc62523af2b031ff6ec0abc689b4a950f53f772a30908c",
  "bb85d31fe1837f26d8d2463d1531d0d67724635e6b141f3682a89169f89f2f66",
  "60ea3d945096aec508036b214ef97e592e63b96ad796639c4a452230b7a195c4",
];
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** Reverse only the reviewed root additions on an archival comparison clone. */
export function restoreQualifiedRootJob(id: string, job: Job): void {
  if (plannerNeeds.has(id)) {
    assert.equal(job.needs, "iteration-plan", `${id}: authenticated pre-run planner dependency`);
    delete job.needs;
  }
  if (["nix-flake", "vue-parity", "coverage", "full-qualification"].includes(id)) {
    assert.equal(job.if, fullRetirement);
    job.if = fullOnly;
  }
  if (id === "full-qualification") {
    assert.equal(
      job.with?.["retirement-full"],
      "${{ needs.iteration-plan.outputs.retirement-full == 'true' }}",
    );
    delete job.with["retirement-full"];
  }
  if (id === "full-js-report") {
    assert.equal(job.if, `\${{ always() && (${full} || ${flag}) }}`);
    job.if = `\${{ always() && (${full}) }}`;
    assert.deepEqual(job.needs, [
      "iteration-plan",
      "full-qualification",
      "check-js",
      "instruction-counts",
    ]);
    job.needs = ["full-qualification", "check-js", "instruction-counts"];
  }
  if (id === "source-coverage") {
    const predicate = job.if;
    assert.ok(predicate?.endsWith(` || ${flag} }}`));
    assert.ok(predicate);
    job.if = predicate.slice(0, -` || ${flag} }}`.length) + " }}";
  }
  if (id === "test-report") {
    assert.ok(Array.isArray(job.needs));
    assert.equal(job.needs[1], "legacy-deletion-guard");
    assert.equal(job.needs.filter((name) => name === "legacy-deletion-guard").length, 1);
    job.needs.splice(1, 1);
  }
  if (id === "check-js") {
    const steps = job.steps;
    assert.ok(steps);
    for (const name of ["Check Davinci source inventories", "Check JS/TS"]) {
      const selected: Step[] = steps.filter((step) => step.name === name);
      assert.equal(selected.length, 1);
      assert.equal(selected[0].if, fullRetirement);
      selected[0].if = fullOnly;
    }
    const runtime = steps.filter(
      (step) => step.uses === "./.github/actions/setup-js-check-runtime",
    );
    assert.equal(runtime.length, 1);
    assert.deepEqual(runtime[0].with, { full: fullRetirement });
    runtime[0].with = { full: fullOnly };
    assert.equal(
      steps.some((step) => step.name === guard.name),
      false,
    );
    assert.ok(steps[1].uses?.startsWith("voidzero-dev/setup-vp@"));
    assert.equal(steps[2].name, "Check Davinci source inventories");
    steps.splice(2, 0, structuredClone(guard));
  }
  if (id === "iteration-plan") {
    const outputs = job.outputs;
    const steps = job.steps;
    assert.ok(outputs && steps);
    for (const [name, value] of Object.entries({
      full: "${{ steps.plan.outputs.full }}",
      "audit-required": "${{ steps.scope.outputs.audit-required }}",
      "qualified-plan-sha256": "${{ steps.scope.outputs.qualified-plan-sha256 }}",
      "qualified-closure-sha256": "${{ steps.scope.outputs.qualified-closure-sha256 }}",
      "retirement-full": "${{ steps.retirement.outputs.retirement-full }}",
      retirement: "${{ steps.retirement.outputs.retirement }}",
      "retirement-plan": "${{ steps.retirement.outputs.retirement-plan }}",
    })) {
      assert.equal(outputs[name], value);
      delete outputs[name];
    }
    assert.equal(digest(steps[2]), stepDigests[0]);
    steps.splice(2, 1);
    assert.deepEqual(steps.slice(-5).map(digest), stepDigests.slice(1));
    steps.splice(-5, 5);
    const plan = steps.at(-1);
    assert.equal(plan?.name, "Select product and dependency checks");
    assert.ok(plan?.env);
    assert.equal(plan.env.RETIREMENT_FULL, "${{ steps.retirement.outputs.retirement-full }}");
    delete plan.env.RETIREMENT_FULL;
  }
}
