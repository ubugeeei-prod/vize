/** Synthetic complete-family cross-checks only: literal seeds, no product data,
 * lottery, CLI, host setup, filesystem writes, builds or qualification claims. */
import assert from "node:assert/strict";
import test from "node:test";
import * as shipped from "../stats-family16/statistics.ts";
import { assessProtocolGuards } from "../stats-family16/protocol-guards.ts";
import type {
  Cohort,
  Custody,
  FamilyPlan,
  Observation,
  Slot,
  VariantPlan,
} from "../stats-family16/statistics.ts";
import {
  assertFormatterCohort,
  assertFormatterGlobalRegistration,
  assertFormatterVariantPlan,
} from "../formatter-runtime-schema.ts";
import {
  assertPublishedIndependent,
  independentScheduledSlots,
  independentT23Critical,
  independentUniformInt,
  recomputeIndependentFamily,
} from "./independent-family.ts";

const variants = ["F4", "F5"] as const,
  workloads = ["c2", "optional-observer"] as const,
  lanes = ["1t", "max"] as const;
const sources = {
  base: "609a688ae09c01a52a3c2ffa22c2acef742691d1",
  F4: "71d4356244d8d5e1f09df790bc06c3e684c3ac5e",
  F5: "6b8c3c1f4b563abe6933e292deb413e222fdea80",
};
const key = (slot: Slot) =>
  `${slot.workload}/${slot.lane}/${slot.stratum}/${slot.block}/${slot.position}`;
function custody(plan: VariantPlan): Custody {
  return {
    globalRegistrationSha256: plan.globalRegistrationSha256,
    variantPlanSha256: shipped.sha256(shipped.variantPlanBytes(plan)),
    completeRawEvidence: true,
    completeCorrectness: true,
    allFilesUnchanged: true,
    executableHashesVerifiedBeforeAndAfter: true,
    sourceProfileWorkloadsAffinityAndRootsVerified: true,
    noCompilationInsideMeasurement: true,
    scheduleArchivedBeforeB: true,
    noCarryoverAssumptionAccepted: true,
    cltAndNoDominantStratumAssumptionsAccepted: true,
    globalRegistrationArchivedBeforeEitherB: true,
    sourceDriverAndArtifactsVerified: true,
  };
}
function fixture(pathological = false): { family: FamilyPlan; cohorts: Cohort[] } {
  const registration = shipped.createGlobalRegistration({
    freezeManifestSha256: "10".repeat(32),
    analysisModuleSha256: "8b7e5db21f3d8bf746f9449918311a24e2e47ef66ebbdac0ff2408afb817f36e",
    variants: variants.map((variant, index) => ({
      variant,
      scheduleSeed: (index ? "13" : "11").repeat(32),
      analysisSeed: (index ? "14" : "12").repeat(32),
      binding: {
        baselineSourceSha: sources.base,
        candidateSourceSha: sources[variant],
        driverSourceSha: "a".repeat(40),
        baselineExecutableSha256: "b".repeat(64),
        candidateExecutableSha256: (index ? "d" : "c").repeat(64),
      },
    })),
  });
  assertFormatterGlobalRegistration(registration);
  const plans = variants.map((variant, index) =>
    shipped.createVariantPlan(registration, variant, {
      hostManifestSha256: (index ? "16" : "15").repeat(32),
      cells: workloads.flatMap((workload) =>
        lanes.map((lane) => ({ workload, lane, repetitions: index ? 3 : 2, expectedExitCode: 1 })),
      ),
    }),
  );
  const family = shipped.createFamilyPlan(registration, plans);
  const cohorts = plans.map((plan) => {
    assertFormatterVariantPlan(plan);
    const slots = new Map(plan.slots.map((slot) => [key(slot), slot]));
    const observations: Observation[] = plan.slots.map((slot) => {
      const previous =
        slot.position > 0
          ? slots.get(
              `${slot.workload}/${slot.lane}/${slot.stratum}/${slot.block}/${slot.position - 1}`,
            )
          : undefined;
      let effect = -(20 + (slot.stratum % 4)),
        aLatency = 0,
        aRss = 0;
      if (pathological) {
        if (plan.variant === "F4") {
          if (
            slot.workload === "c2" &&
            slot.lane === "1t" &&
            previous?.role === "B" &&
            slot.role !== "B"
          )
            aLatency = aRss = 5 + (slot.stratum % 3);
          if (slot.workload === "c2" && slot.lane === "max" && slot.role === "A2")
            aLatency = aRss = 3;
          if (slot.workload === "optional-observer" && slot.lane === "1t") effect = -20;
          if (slot.workload === "optional-observer" && slot.lane === "max")
            effect = slot.stratum === 23 ? -100 : -400;
        } else {
          if (slot.workload === "c2" && slot.lane === "1t") effect = 20 + (slot.stratum % 4);
          if (
            slot.workload === "c2" &&
            slot.lane === "max" &&
            previous?.role === "B" &&
            slot.role !== "B"
          )
            aLatency = aRss = slot.stratum % 2 ? 2 : -2;
          if (
            slot.workload === "optional-observer" &&
            slot.lane === "1t" &&
            previous?.role === "B" &&
            slot.role !== "B"
          )
            aLatency = aRss = 4;
          if (slot.workload === "optional-observer" && slot.lane === "max" && slot.role === "A2") {
            // Small residual label contrast relative to heterogeneous legal
            // sign groups: exercises p-values strictly between the endpoints.
            aLatency = (slot.stratum % 5) - 2;
            aRss = (slot.stratum % 7) - 3;
          }
        }
      }
      const latency = 1000 + (slot.role === "B" ? effect : aLatency),
        rss = 1000 + (slot.role === "B" ? effect : aRss);
      const cell = plan.cells.find(
        (cell) => cell.workload === slot.workload && cell.lane === slot.lane,
      );
      assert(cell);
      return {
        ...slot,
        latencyDurationsMs:
          cell.repetitions === 2
            ? [latency - 0.25, latency + 0.25]
            : [latency - 0.25, latency, latency + 0.25],
        latencyExitCodes: Array.from({ length: cell.repetitions }, () => 1),
        peakRssBytes: rss * 10_000,
        rssExitCode: 1,
        complete: true,
        evidenceSha256: "17".repeat(32),
      };
    });
    const cohort: Cohort = { variant: plan.variant, observations, custody: custody(plan) };
    assertFormatterCohort(cohort, plan);
    return cohort;
  });
  return { family, cohorts };
}

test("independent cos22 t23 criticals and unbiased rejection arithmetic match independent references", () => {
  assert(Math.abs(independentT23Critical(0.05 / 16) - 3.0094539285447355) < 1e-11);
  assert(Math.abs(independentT23Critical(0.05 / 32) - shipped.tCritical(0.05 / 32, 23)) < 1e-11);
  assert(Math.abs(independentT23Critical(0.025) - shipped.tCritical(0.025, 23)) < 1e-11);
  assert.throws(() => independentT23Critical(0));
  const words = [0xffff_ffff, 0xffff_fffe, 7];
  let calls = 0;
  assert.equal(
    independentUniformInt(6, () => words[calls++]!),
    1,
  );
  assert.equal(calls, 3, "both high modulo-tail words must be rejected");
  assert.throws(() => independentUniformInt(0, () => 0));
});

test("independent seeded schedule reproduces both frozen complete 96-stratum variant plans", () => {
  const { family } = fixture();
  for (const plan of family.variants) {
    const before = JSON.stringify(plan);
    assert.deepEqual(independentScheduledSlots(plan.scheduleSeed), plan.slots);
    assert.equal(plan.slots.length, 1728);
    assert.equal(JSON.stringify(plan), before);
  }
  assert.notDeepEqual(
    independentScheduledSlots("11".repeat(32)),
    independentScheduledSlots("13".repeat(32)),
  );
});

test("complete clean family cross-checks every published numeric/status field and inclusive AA ties", () => {
  const { family, cohorts } = fixture(),
    before = JSON.stringify({ family, cohorts });
  const derived = recomputeIndependentFamily(family, cohorts),
    assessment = shipped.analyzeFamily(family, cohorts);
  const guards = assessProtocolGuards({ family, cohorts, primaryAssessment: assessment }, shipped);
  const decision = {
    overallStatus: guards.overallStatus,
    globalRegistrationSha256: assessment.globalRegistrationSha256,
  };
  assertPublishedIndependent(derived, assessment, guards, decision);
  assert.equal(derived.overallStatus, "SUPPORTED_APPROXIMATELY");
  assert.equal(derived.assessment.primary.length, 16);
  assert.equal(derived.guards.carryover.length, 16);
  assert.equal(derived.assessment.descriptiveRows.length, 3456);
  assert(
    derived.assessment.aa.every(
      (row) => row.pValue === 1 && !row.holmRejected && row.draws === 99_999,
    ),
  );
  assert(
    derived.guards.carryover.every(
      (row) =>
        row.lowerBound === null && row.upperBound === null && row.flag === "NO_OBSERVED_EVIDENCE",
    ),
  );
  assert.equal(JSON.stringify({ family, cohorts }), before, "no input or raw order mutation");
  const endpoint = derived.assessment.primary[0]!;
  assert.equal(endpoint.descriptive.A1.n, 288, "descriptive latency uses every constituent");
  assert(endpoint.descriptive.A1.max > endpoint.descriptive.A1.mean);

  for (const mutate of [
    (row: shipped.Assessment) => {
      row.aa[0]!.pValue = 0.99999;
    },
    (row: shipped.Assessment) => {
      row.primary[0]!.meanDifference += 0.001;
    },
    (row: shipped.Assessment) => {
      row.primary[0]!.descriptive.B.p99 += 0.001;
    },
    (row: shipped.Assessment) => {
      row.primary[0]!.status = "HOLD";
    },
    (row: shipped.Assessment) => {
      row.primary.pop();
    },
  ]) {
    const wrong = structuredClone(assessment);
    mutate(wrong);
    assert.throws(() => assertPublishedIndependent(derived, wrong, guards, decision));
  }
  const tolerated = structuredClone(assessment);
  tolerated.primary[0]!.meanDifference += 1e-9;
  assert.doesNotThrow(() => assertPublishedIndependent(derived, tolerated, guards, decision));
  const wrongGuard = structuredClone(guards);
  wrongGuard.carryover[0]!.strata[0]!.contributors[0]!.cost += 0.001;
  assert.throws(() => assertPublishedIndependent(derived, assessment, wrongGuard, decision));
  assert.throws(() =>
    assertPublishedIndependent(derived, assessment, guards, { ...decision, overallStatus: "HOLD" }),
  );
});

test("complete pathological family reproduces exact MC/Holm16, latent carryover, dominance and degenerate HOLD", () => {
  const { family, cohorts } = fixture(true),
    derived = recomputeIndependentFamily(family, cohorts);
  const assessment = shipped.analyzeFamily(family, cohorts),
    guards = assessProtocolGuards({ family, cohorts, primaryAssessment: assessment }, shipped);
  assertPublishedIndependent(derived, assessment, guards, {
    overallStatus: guards.overallStatus,
    globalRegistrationSha256: assessment.globalRegistrationSha256,
  });
  assert.equal(derived.overallStatus, "HOLD");
  const primary = (name: string) => {
    const row = derived.assessment.primary.find((row) => row.endpoint === name);
    assert(row);
    return row;
  };
  const context = (name: string) => {
    const row = derived.guards.carryover.find((row) => row.endpoint === name);
    assert(row);
    return row;
  };
  const aa = (name: string) => {
    const row = derived.assessment.aa.find((row) => row.endpoint === name);
    assert(row);
    return row;
  };
  assert.equal(primary("F4/optional-observer/1t/latencyMs").upperBound, null);
  assert.equal(primary("F4/optional-observer/1t/latencyMs").status, "HOLD");
  assert.equal(primary("F4/optional-observer/max/latencyMs").status, "SUPPORTED_APPROXIMATELY");
  assert.equal(
    derived.guards.dominance.find((row) => row.endpoint === "F4/optional-observer/max/latencyMs")!
      .flag,
    "HOLD",
  );
  assert.equal(
    aa("F4/c2/1t/latencyMs").pValue,
    1,
    "balanced A labels miss the latent previous-B context",
  );
  assert.equal(context("F4/c2/1t/latencyMs").flag, "HOLD");
  assert.equal(context("F5/optional-observer/1t/latencyMs").sampleVariance, 0);
  assert.equal(context("F5/optional-observer/1t/latencyMs").lowerBound, null);
  assert.equal(context("F5/optional-observer/1t/latencyMs").flag, "HOLD");
  assert.equal(context("F5/c2/max/latencyMs").flag, "NO_OBSERVED_EVIDENCE");
  assert.equal(primary("F5/c2/1t/latencyMs").status, "HOLD");
  assert.equal(aa("F4/c2/max/latencyMs").pValue, 0.00001);
  assert.equal(aa("F4/c2/max/latencyMs").holmRejected, true);
  const intermediate = aa("F5/optional-observer/max/latencyMs").pValue;
  assert(
    intermediate > 0.00001 && intermediate < 1,
    "nontrivial fixed MC stream must be exercised",
  );
  assert.equal(
    derived.guards.carryover.reduce((sum, row) => sum + row.strata.length, 0),
    384,
  );
  assert.equal(
    derived.guards.carryover.reduce(
      (sum, row) => sum + row.strata.reduce((n, stratum) => n + stratum.contributors.length, 0),
      0,
    ),
    3072,
  );
});

test("incomplete/sparse/duplicate families and negative custody/bindings reject before inference", () => {
  const badInputs: ((input: ReturnType<typeof fixture>) => void)[] = [
    (input) => {
      input.family.variants = input.family.variants.slice(1);
    },
    (input) => {
      input.cohorts.pop();
    },
    (input) => {
      input.cohorts[1] = input.cohorts[0]!;
    },
    (input) => {
      input.cohorts[0]!.observations = input.cohorts[0]!.observations.slice(1);
    },
    (input) => {
      const rows = [...input.cohorts[0]!.observations];
      delete rows[0];
      input.cohorts[0]!.observations = rows;
    },
    (input) => {
      const rows = [...input.cohorts[0]!.observations];
      rows[1] = rows[0]!;
      input.cohorts[0]!.observations = rows;
    },
    (input) => {
      const rows = [...input.cohorts[0]!.observations];
      [rows[0], rows[1]] = [rows[1]!, rows[0]!];
      input.cohorts[0]!.observations = rows;
    },
    (input) => {
      input.cohorts[0]!.custody.completeCorrectness = false;
    },
    (input) => {
      input.cohorts[0]!.custody.variantPlanSha256 = "0".repeat(64);
    },
    (input) => {
      input.family.variants[0]!.binding.candidateExecutableSha256 = "0".repeat(64);
    },
    (input) => {
      input.family.variants[1]!.binding.driverSourceSha = "e".repeat(40);
    },
    (input) => {
      input.family.variants[0]!.analysisSeed = "44".repeat(32);
    },
    (input) => {
      input.family.variants[0]!.freezeManifestSha256 = "0".repeat(64);
    },
    (input) => {
      input.family.variants[0]!.slots = independentScheduledSlots("44".repeat(32));
    },
    (input) => {
      input.family.registration.variants[1]!.analysisSeed =
        input.family.registration.variants[0]!.scheduleSeed;
    },
    (input) => {
      input.cohorts[1]!.observations[0]!.latencyDurationsMs = [Number.NaN, 1, 1];
    },
    (input) => {
      input.cohorts[0]!.observations[0]!.latencyDurationsMs = [1];
    },
    (input) => {
      const values = [1, 1];
      delete values[0];
      input.cohorts[0]!.observations[0]!.latencyDurationsMs = values;
    },
    (input) => {
      input.cohorts[0]!.observations[0]!.rssExitCode = 0;
    },
    (input) => {
      input.cohorts[0]!.observations[0]!.peakRssBytes = -1;
    },
  ];
  for (const mutate of badInputs) {
    const input = fixture();
    mutate(input);
    assert.throws(() => recomputeIndependentFamily(input.family, input.cohorts));
  }
});
