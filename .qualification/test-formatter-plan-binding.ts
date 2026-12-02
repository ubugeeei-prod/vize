/** Genuine wrong-context plans, not just malformed types. Literal synthetic
 * fixture seeds; only temporary marker files and a synthetic marker child. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  assertFormatterRegisteredPlan,
  withFormatterRegisteredPlan,
} from "./formatter-plan-binding.ts";
import {
  assertFormatterGlobalRegistration,
  assertFormatterVariantPlan,
} from "./formatter-runtime-schema.ts";
import { KNOWN_FROZEN_HASHES, SOURCES } from "./registration/prepare-registration.ts";
import {
  createGlobalRegistration,
  createVariantPlan,
  globalRegistrationBytes,
  sha256,
  variantPlanBytes,
  type GlobalRegistration,
  type VariantPlan,
} from "./stats-family16/statistics.ts";

function fixture() {
  const registration = createGlobalRegistration({
    freezeManifestSha256: "e".repeat(64),
    analysisModuleSha256: KNOWN_FROZEN_HASHES.familyModule,
    variants: (["F4", "F5"] as const).map((variant, index) => ({
      variant,
      scheduleSeed: String(index * 2 + 1).repeat(64),
      analysisSeed: String(index * 2 + 2).repeat(64),
      binding: {
        baselineSourceSha: SOURCES.base.sha,
        candidateSourceSha: SOURCES[variant].sha,
        driverSourceSha: "a".repeat(40),
        baselineExecutableSha256: "b".repeat(64),
        candidateExecutableSha256: (variant === "F4" ? "c" : "d").repeat(64),
      },
    })),
  });
  const host = {
    hostManifestSha256: "f".repeat(64),
    cells: (["c2", "optional-observer"] as const).flatMap((workload) =>
      (["1t", "max"] as const).map((lane) => ({
        workload,
        lane,
        repetitions: 2,
        expectedExitCode: 1,
      })),
    ),
  };
  return { registration, host, plan: createVariantPlan(registration, "F4", host) };
}

function assertEffectsBlocked(plan: unknown, registration: unknown, message: RegExp) {
  let hostCalls = 0,
    invocationCalls = 0;
  assert.throws(
    () =>
      withFormatterRegisteredPlan(plan, registration, () => {
        hostCalls++;
        invocationCalls++;
      }),
    message,
  );
  assert.equal(hostCalls, 0, "downstream host marker must remain untouched");
  assert.equal(invocationCalls, 0, "downstream invocation marker must remain untouched");
}

test("valid registered plan preserves original references, key order and exact serialized bytes", () => {
  const { plan, registration } = fixture(),
    planBefore = variantPlanBytes(plan),
    registrationBefore = globalRegistrationBytes(registration);
  const rawPlan: unknown = plan,
    rawRegistration: unknown = registration;
  assertFormatterRegisteredPlan(rawPlan, rawRegistration);
  assert.equal(rawPlan, plan);
  let calls = 0;
  const result = withFormatterRegisteredPlan(rawPlan, rawRegistration, (p, r) => {
    calls++;
    assert.equal(p, plan);
    assert.equal(r, registration);
    return "synthetic-effect-result";
  });
  assert.equal(calls, 1);
  assert.equal(result, "synthetic-effect-result");
  assert.equal(variantPlanBytes(plan), planBefore);
  assert.equal(globalRegistrationBytes(registration), registrationBefore);
});

test("different schedule seed has genuinely regenerated valid slots but cannot cross the registered boundary", () => {
  const { registration, host, plan } = fixture();
  const otherRegistration = createGlobalRegistration({
    ...registration,
    variants: registration.variants.map((entry) =>
      entry.variant === "F4" ? { ...entry, scheduleSeed: "5".repeat(64) } : entry,
    ),
  });
  const wrong = createVariantPlan(otherRegistration, "F4", host);
  // Keep the claimed global pointer correct so the actual seed-context check,
  // rather than a trivial wrapper-digest mismatch, must reject the plan.
  wrong.globalRegistrationSha256 = sha256(globalRegistrationBytes(registration));
  assert.notDeepEqual(wrong.slots, plan.slots);
  assertFormatterGlobalRegistration(registration);
  assertFormatterVariantPlan(wrong);
  assert.doesNotThrow(() => variantPlanBytes(wrong));
  assertEffectsBlocked(wrong, registration, /schedule seed differs/);
});

test("self-consistent wrong analysis seed cannot call downstream host or invocation markers", () => {
  const { registration, plan } = fixture();
  const wrong = structuredClone(plan);
  wrong.analysisSeed = "6".repeat(64);
  assertFormatterVariantPlan(wrong);
  assertEffectsBlocked(wrong, registration, /analysis seed differs/);
});

test("validly shaped wrong frozen manifest cannot call downstream effects", () => {
  const { registration, plan } = fixture();
  const wrong = structuredClone(plan);
  wrong.freezeManifestSha256 = "0".repeat(64);
  assertFormatterVariantPlan(wrong);
  assertEffectsBlocked(wrong, registration, /frozen manifest differs/);
});

test("other global pointer or source binding is also rejected after complete shape validation", () => {
  const { registration, plan } = fixture();
  const globalPointer = structuredClone(plan);
  globalPointer.globalRegistrationSha256 = "9".repeat(64);
  assertFormatterVariantPlan(globalPointer);
  assertEffectsBlocked(globalPointer, registration, /different global registration/);
  const binding = structuredClone(plan);
  binding.binding.driverSourceSha = "f".repeat(40);
  assertFormatterVariantPlan(binding);
  assertEffectsBlocked(binding, registration, /source\/artifact binding differs/);
});

test("both unknown inputs are fully guarded before effects, not cast into frozen validators", () => {
  const { registration, plan } = fixture();
  assertEffectsBlocked(null, registration, /object/);
  assertEffectsBlocked(plan, null, /object/);
  const malformedPlan: unknown = { ...plan, slots: "not-an-array" };
  assertEffectsBlocked(malformedPlan, registration, /array/);
  const malformedRegistration: unknown = {
    ...registration,
    variants: [{ ...registration.variants[0], binding: { driverSourceSha: 7 } }],
  };
  assertEffectsBlocked(plan, malformedRegistration, /both|registered|length|2/u);
  const wrongModule: VariantPlan = structuredClone(plan);
  wrongModule.analysisModuleSha256 = "0".repeat(64);
  assertEffectsBlocked(wrongModule, registration, /equal|module/u);
  const unknownField: GlobalRegistration & { unknown: boolean } = {
    ...registration,
    unknown: true,
  };
  assertEffectsBlocked(plan, unknownField, /unknown fields/);
});

test("registered callback blocks actual marker writes and synthetic child launches for valid wrong contexts", () => {
  const { registration, host, plan } = fixture();
  const otherRegistration = createGlobalRegistration({
    ...registration,
    variants: registration.variants.map((entry) =>
      entry.variant === "F4" ? { ...entry, scheduleSeed: "5".repeat(64) } : entry,
    ),
  });
  const wrongSchedule = createVariantPlan(otherRegistration, "F4", host);
  wrongSchedule.globalRegistrationSha256 = sha256(globalRegistrationBytes(registration));
  assert.notDeepEqual(wrongSchedule.slots, plan.slots);
  const wrongAnalysis = structuredClone(plan);
  wrongAnalysis.analysisSeed = "6".repeat(64);
  const wrongManifest = structuredClone(plan);
  wrongManifest.freezeManifestSha256 = "0".repeat(64);
  const cases = [
    { plan: wrongSchedule, error: /schedule seed differs/ },
    { plan: wrongAnalysis, error: /analysis seed differs/ },
    { plan: wrongManifest, error: /frozen manifest differs/ },
  ];
  const directory = mkdtempSync(join(tmpdir(), "vize-plan-boundary-"));
  const hostMarker = join(directory, "host-marker"),
    childMarker = join(directory, "child-marker");
  let writes = 0,
    launches = 0;
  const effect = () => {
    writes++;
    writeFileSync(hostMarker, "synthetic-host-marker");
    launches++;
    const child = spawnSync(
      process.execPath,
      [
        "-e",
        "require('node:fs').writeFileSync(process.argv[1], 'synthetic-child-marker')",
        childMarker,
      ],
      { timeout: 5_000, stdio: "pipe" },
    );
    assert.ifError(child.error);
    assert.equal(child.status, 0);
  };
  try {
    // The positive control demonstrates that this callback really writes and
    // launches when given a valid registered context.
    withFormatterRegisteredPlan(plan, registration, effect);
    assert.equal(writes, 1);
    assert.equal(launches, 1);
    assert(existsSync(hostMarker));
    assert(existsSync(childMarker));
    rmSync(hostMarker);
    rmSync(childMarker);
    writes = 0;
    launches = 0;
    for (const entry of cases) {
      assertFormatterVariantPlan(entry.plan);
      assert.throws(
        () => withFormatterRegisteredPlan(entry.plan, registration, effect),
        entry.error,
      );
      assert.equal(writes, 0);
      assert.equal(launches, 0);
      assert.deepEqual(readdirSync(directory), [], "no marker bytes may be created");
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
