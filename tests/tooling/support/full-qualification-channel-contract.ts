import assert from "node:assert/strict";

type Step = { id?: string; with?: Record<string, unknown>; env?: Record<string, unknown> };
type RoutingJob = {
  needs?: unknown;
  with?: Record<string, unknown>;
  outputs?: Record<string, unknown>;
  steps?: Step[];
};
const helper = "/tools/support/compat/github/full-qualification-channel.ts";
const beforeCheckout =
  [
    "/package.json",
    "/tools/support/compat/github/plan-check-inputs.ts",
    "/tools/support/compat/github/comparison-base.ts",
    "/tools/support/github/opinionated-source-inputs.ts",
  ].join("\n") + "\n";
const afterCheckout = beforeCheckout.replace(
  "/tools/support/github/opinionated-source-inputs.ts",
  `${helper}\n/tools/support/github/opinionated-source-inputs.ts\n/tools/support/repository-layout.ts`,
);

/** Authenticate only the reviewed routing fields before the immutable job digests. */
export function beforeV1ReleaseRouting<T extends object>(
  job: T,
  site: "iteration-plan" | "full-qualification",
): T {
  const before = structuredClone(job) as T & RoutingJob;
  if (site === "full-qualification") {
    assert.equal(before.needs, "iteration-plan");
    assert.ok(before.with);
    assert.equal(
      before.with["enforce-v1-complete"],
      "${{ needs.iteration-plan.outputs.v1-completeness-required != 'false' }}",
    );
    delete before.needs;
    delete before.with["enforce-v1-complete"];
    return before;
  }
  assert.equal(site, "iteration-plan");
  assert.ok(before.outputs && before.steps);
  assert.equal(
    before.outputs["v1-completeness-required"],
    "${{ steps.plan.outputs.v1-completeness-required }}",
  );
  delete before.outputs["v1-completeness-required"];
  const plans = before.steps.filter((step) => step.id === "plan");
  assert.equal(plans.length, 1);
  const plan = plans.at(0);
  assert.ok(plan?.env);
  assert.equal(plan.env.RELEASE_QUALIFICATION, "${{ inputs.release-qualification == true }}");
  delete plan.env.RELEASE_QUALIFICATION;
  const checkouts = before.steps.filter(
    (step) =>
      typeof step.with?.["sparse-checkout"] === "string" &&
      step.with["sparse-checkout"].includes(helper),
  );
  assert.equal(checkouts.length, 1);
  const checkout = checkouts.at(0);
  assert.ok(checkout?.with);
  assert.equal(checkout.with["sparse-checkout"], afterCheckout);
  checkout.with["sparse-checkout"] = beforeCheckout;
  return before;
}
