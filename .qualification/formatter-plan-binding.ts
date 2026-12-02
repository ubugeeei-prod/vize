/** Guard the complete registered context before any host/input/CLI effect.
 * Validate in place: original objects, order and serialized bytes are preserved. */
import assert from "node:assert/strict";
import {
  assertFormatterGlobalRegistration,
  assertFormatterVariantPlan,
} from "./formatter-runtime-schema.ts";
import {
  globalRegistrationBytes,
  sha256,
  type GlobalRegistration,
  type VariantPlan,
} from "./stats-family16/statistics.ts";

function checkedPair(plan: unknown, registration: unknown) {
  // The frozen validators accept typed inputs. Complete unknown guards must
  // precede their use, including canonical serialization and hash comparison.
  assertFormatterGlobalRegistration(registration);
  assertFormatterVariantPlan(plan);
  const registered = registration.variants.find((entry) => entry.variant === plan.variant);
  assert(registered, "plan variant is not globally registered");
  assert.deepEqual(
    plan.binding,
    registered.binding,
    "plan source/artifact binding differs from registration",
  );
  assert.equal(
    plan.globalRegistrationSha256,
    sha256(globalRegistrationBytes(registration)),
    "plan points to a different global registration",
  );
  assert.equal(
    plan.scheduleSeed,
    registered.scheduleSeed,
    "plan schedule seed differs from registration",
  );
  assert.equal(
    plan.analysisSeed,
    registered.analysisSeed,
    "plan analysis seed differs from registration",
  );
  assert.equal(
    plan.freezeManifestSha256,
    registration.freezeManifestSha256,
    "plan frozen manifest differs from registration",
  );
  assert.equal(
    plan.analysisModuleSha256,
    registration.analysisModuleSha256,
    "plan analysis module differs from registration",
  );
  return { plan, registration };
}

export function assertFormatterRegisteredPlan(
  plan: unknown,
  registration: unknown,
): asserts plan is VariantPlan {
  checkedPair(plan, registration);
}

/** Optional explicit pre-effect boundary. Every validation/comparison completes
 * synchronously before the supplied effect is called, even for async results. */
export function withFormatterRegisteredPlan<Result>(
  plan: unknown,
  registration: unknown,
  effect: (plan: VariantPlan, registration: GlobalRegistration) => Result,
): Result {
  const checked = checkedPair(plan, registration);
  return effect(checked.plan, checked.registration);
}
