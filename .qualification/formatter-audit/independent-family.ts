/** Independent fixed-protocol recomputation from complete retained observations.
 * Only frozen TYPES are imported. No frozen analyzer/validator/numerics execute.
 * Caller must first apply the complete unknown JSON guards and physical custody
 * audit. This module independently rejects incomplete/binding-invalid families
 * before MC; it never changes counts, samples, thresholds or invocation costs.
 * Evidence remains approximate and workload/host-period specific, never a
 * distribution-free, universal, tail-equivalence or product-readiness verdict. */
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import type {
  AAResult,
  Assessment,
  Cell,
  Cohort,
  Descriptive,
  FamilyPlan,
  Metric,
  Observation,
  PrimaryResult,
  Role,
  Slot,
  Variant,
  VariantPlan,
  VariantRegistration,
} from "../stats-family16/statistics.ts";
import type {
  CarryoverDiagnostic,
  Contributor,
  DominanceDiagnostic,
  GuardResult,
  StratumContext,
} from "../stats-family16/protocol-guards.ts";

const POLICY = Object.freeze({
  strata: 24,
  blocks: 6,
  variants: 2,
  primaryEndpoints: 16,
  familyAlpha: 0.05,
  margin: 0,
  degreesOfFreedom: 23,
  aaDraws: 99_999,
  aaFamilyAlpha: 0.05,
  aaEndpoints: 16,
  schema: "formatter-triplet-arithmetic-family16-v2",
});
const GUARD_POLICY = Object.freeze({
  schema: "formatter-protocol-guards-v1",
  endpoints: 16,
  strata: 24,
  blocks: 6,
  dominanceThreshold: 1 / 4,
  carryoverFamilyAlpha: 0.05,
  carryoverTail: 0.05 / (2 * 16),
  degreesOfFreedom: 23,
});
const ANALYSIS_SHA = "8b7e5db21f3d8bf746f9449918311a24e2e47ef66ebbdac0ff2408afb817f36e";
const SOURCES = {
  base: "609a688ae09c01a52a3c2ffa22c2acef742691d1",
  F4: "71d4356244d8d5e1f09df790bc06c3e684c3ac5e",
  F5: "6b8c3c1f4b563abe6933e292deb413e222fdea80",
} as const;
const VARIANTS = ["F4", "F5"] as const,
  WORKLOADS = ["c2", "optional-observer"] as const;
const LANES = ["1t", "max"] as const,
  METRICS = ["latencyMs", "peakRssBytes"] as const;
const PERMUTATIONS: readonly (readonly Role[])[] = [
  ["A1", "A2", "B"],
  ["A1", "B", "A2"],
  ["A2", "A1", "B"],
  ["A2", "B", "A1"],
  ["B", "A1", "A2"],
  ["B", "A2", "A1"],
];
const SLOT_FIELDS = ["workload", "lane", "stratum", "block", "position", "role"] as const;
const CUSTODY_FLAGS = [
  "completeRawEvidence",
  "completeCorrectness",
  "allFilesUnchanged",
  "executableHashesVerifiedBeforeAndAfter",
  "sourceProfileWorkloadsAffinityAndRootsVerified",
  "noCompilationInsideMeasurement",
  "scheduleArchivedBeforeB",
  "noCarryoverAssumptionAccepted",
  "cltAndNoDominantStratumAssumptionsAccepted",
  "globalRegistrationArchivedBeforeEitherB",
  "sourceDriverAndArtifactsVerified",
] as const;
const LIMITATIONS = [
  "Independent recomputation of the registered approximate arithmetic/conditional-MC protocol only.",
  "No finite-sample distribution-free guarantee, no proof of no carryover or unseen rare tails.",
  "A/A and carryover are separate diagnostic families; combined false-alarm probability is not claimed to be 5%.",
  "Only the full registered F4/F5 family is assessed; no subset, offsets, trimming, cross-host subtraction or readiness inference.",
] as const;
const digest = (bytes: string) => createHash("sha256").update(bytes).digest("hex");
const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
const mean = (values: readonly number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;
const key = (row: Slot) =>
  `${row.workload}/${row.lane}/${row.stratum}/${row.block}/${row.position}`;
const cost = (row: Observation, metric: Metric) =>
  metric === "latencyMs" ? mean(row.latencyDurationsMs) : row.peakRssBytes;
function hash(value: unknown): asserts value is string {
  assert(typeof value === "string" && /^[a-f0-9]{64}$/u.test(value), "invalid SHA256/seed");
}
function dense(value: unknown, length: number, name: string): asserts value is unknown[] {
  assert(Array.isArray(value) && value.length === length, `${name}: fixed complete count required`);
  for (let i = 0; i < length; i++) assert(Object.hasOwn(value, i), `${name}: sparse array`);
}

/** For nu=23, x=sqrt(nu)tan(theta) turns the t density into cos^22(theta).
 * Integrate by the elementary reduction recurrence, independent of the shipped
 * Lanczos/incomplete-beta algorithm. Fixed bisection is numerical, not new data. */
export function independentT23Critical(tail: number): number {
  assert(Number.isFinite(tail) && tail > 0 && tail < 0.5, "positive t23 tail required");
  const integral = (theta: number) => {
    let result = theta;
    for (let power = 2; power <= 22; power += 2)
      result =
        (Math.sin(theta) * Math.cos(theta) ** (power - 1)) / power + ((power - 1) / power) * result;
    return result;
  };
  const normalizer = integral(Math.PI / 2);
  let low = 0,
    high = 32;
  const survival = (value: number) =>
    0.5 * (1 - integral(Math.atan(value / Math.sqrt(23))) / normalizer);
  assert(survival(high) <= tail, "tail outside fixed independent t23 numerical bracket");
  for (let iteration = 0; iteration < 100; iteration++) {
    const middle = (low + high) / 2;
    if (survival(middle) > tail) low = middle;
    else high = middle;
  }
  return high;
}

/** HMAC byte stream independently ported from the protocol: 64-bit big-endian
 * counter, domain + NUL, 32-bit big-endian words; unbiased range rejection. */
class Stream {
  private readonly secret: Buffer;
  private readonly domain: string;
  private counter = 0n;
  private bytes = Buffer.alloc(0);
  private offset = 0;
  constructor(seed: string, domain: string) {
    hash(seed);
    this.secret = Buffer.from(seed, "hex");
    this.domain = domain;
  }
  word(): number {
    if (this.offset === this.bytes.length) {
      const counter = Buffer.alloc(8);
      counter.writeBigUInt64BE(this.counter++);
      this.bytes = createHmac("sha256", this.secret)
        .update(this.domain)
        .update("\0")
        .update(counter)
        .digest();
      this.offset = 0;
    }
    const value = this.bytes.readUInt32BE(this.offset);
    this.offset += 4;
    return value;
  }
  uniform(count: number): number {
    return independentUniformInt(count, () => this.word());
  }
}

export function independentUniformInt(count: number, draw: () => number): number {
  assert(Number.isSafeInteger(count) && count > 0 && count <= 2 ** 32);
  const limit = 2 ** 32 - (2 ** 32 % count);
  for (;;) {
    const value = draw();
    assert(Number.isInteger(value) && value >= 0 && value < 2 ** 32);
    if (value < limit) return value % count;
  }
}

export function independentScheduledSlots(seed: string): Slot[] {
  const slots: Slot[] = [];
  for (const workload of WORKLOADS)
    for (const lane of LANES)
      for (let stratum = 0; stratum < 24; stratum++) {
        const stream = new Stream(seed, `schedule/${workload}/${lane}/${stratum}`),
          order = [0, 1, 2, 3, 4, 5];
        for (let i = 5; i > 0; i--) {
          const j = stream.uniform(i + 1);
          [order[i], order[j]] = [order[j]!, order[i]!];
        }
        for (const [block, permutation] of order.entries())
          for (const [position, role] of PERMUTATIONS[permutation]!.entries())
            slots.push({ workload, lane, stratum, block, position, role });
      }
  return slots;
}

function validateComplete(family: FamilyPlan, cohorts: readonly Cohort[]) {
  assert.equal(family.schema, POLICY.schema);
  const registration = family.registration;
  assert.equal(registration.schema, POLICY.schema);
  assert.equal(registration.analysisModuleSha256, ANALYSIS_SHA);
  hash(registration.freezeManifestSha256);
  dense(registration.variants, 2, "registered variants");
  const variants = new Set<Variant>(),
    seeds = new Set<string>();
  for (const entry of registration.variants) {
    assert(
      VARIANTS.includes(entry.variant) && !variants.has(entry.variant),
      "unknown/duplicate registered variant",
    );
    variants.add(entry.variant);
    for (const seed of [entry.scheduleSeed, entry.analysisSeed]) {
      hash(seed);
      assert(!seeds.has(seed), "reused registered seed");
      seeds.add(seed);
    }
    assert.equal(entry.binding.baselineSourceSha, SOURCES.base);
    assert.equal(entry.binding.candidateSourceSha, SOURCES[entry.variant]);
    assert.match(entry.binding.driverSourceSha, /^[a-f0-9]{40}$/u);
    hash(entry.binding.baselineExecutableSha256);
    hash(entry.binding.candidateExecutableSha256);
  }
  assert.equal(
    registration.variants[0]!.binding.driverSourceSha,
    registration.variants[1]!.binding.driverSourceSha,
  );
  assert.equal(
    registration.variants[0]!.binding.baselineExecutableSha256,
    registration.variants[1]!.binding.baselineExecutableSha256,
  );
  const globalHash = digest(json({ policy: POLICY, registration }));
  dense(family.variants, 2, "variant plans");
  const plans = new Map<Variant, VariantPlan>(),
    planHashes: Record<Variant, string> = { F4: "", F5: "" };
  for (const plan of family.variants) {
    assert(
      VARIANTS.includes(plan.variant) && !plans.has(plan.variant),
      "unknown/duplicate plan variant",
    );
    assert.equal(plan.schema, POLICY.schema);
    const entry: VariantRegistration | undefined = registration.variants.find(
      (row) => row.variant === plan.variant,
    );
    assert(entry, "unregistered plan");
    assert.deepEqual(plan.binding, entry.binding, "plan source/driver/binary binding changed");
    assert.equal(plan.globalRegistrationSha256, globalHash, "global registration binding changed");
    assert.equal(plan.scheduleSeed, entry.scheduleSeed, "registered schedule seed changed");
    assert.equal(plan.analysisSeed, entry.analysisSeed, "registered analysis seed changed");
    assert.equal(plan.freezeManifestSha256, registration.freezeManifestSha256);
    assert.equal(plan.analysisModuleSha256, registration.analysisModuleSha256);
    hash(plan.hostManifestSha256);
    dense(plan.cells, 4, "registered cells");
    const cells = new Set<string>();
    for (const cell of plan.cells) {
      assert(WORKLOADS.includes(cell.workload) && LANES.includes(cell.lane));
      const cellKey = `${cell.workload}/${cell.lane}`;
      assert(!cells.has(cellKey), "duplicate cell");
      cells.add(cellKey);
      assert(
        Number.isSafeInteger(cell.repetitions) && cell.repetitions >= 1 && cell.repetitions <= 128,
      );
      assert.equal(cell.expectedExitCode, 1);
    }
    dense(plan.slots, 1728, "registered slots");
    assert.deepEqual(
      plan.slots,
      independentScheduledSlots(plan.scheduleSeed),
      "independent seeded schedule mismatch",
    );
    plans.set(plan.variant, plan);
    planHashes[plan.variant] = digest(json({ policy: POLICY, plan }));
  }
  dense(cohorts, 2, "cohorts");
  const records = new Map<Variant, Map<string, Observation>>();
  for (const cohort of cohorts) {
    assert(
      VARIANTS.includes(cohort.variant) && !records.has(cohort.variant),
      "unknown/duplicate cohort variant",
    );
    const plan = plans.get(cohort.variant);
    assert(plan, "unregistered cohort");
    assert.equal(cohort.custody.globalRegistrationSha256, globalHash);
    assert.equal(cohort.custody.variantPlanSha256, planHashes[cohort.variant]);
    for (const flag of CUSTODY_FLAGS)
      assert.equal(cohort.custody[flag], true, `unavailable custody: ${flag}`);
    dense(cohort.observations, 1728, "observations");
    const rows = new Map<string, Observation>();
    for (let index = 0; index < 1728; index++) {
      const row: Observation = cohort.observations[index]!,
        slot: Slot = plan.slots[index]!;
      for (const field of SLOT_FIELDS)
        assert.equal(
          row[field],
          slot[field],
          `unknown/missing/duplicate/reordered observation: ${field}`,
        );
      assert(!rows.has(key(row)), "duplicate observation");
      const cell: Cell | undefined = plan.cells.find(
        (value) => value.workload === row.workload && value.lane === row.lane,
      );
      assert(cell);
      dense(row.latencyDurationsMs, cell.repetitions, "latency constituents");
      dense(row.latencyExitCodes, cell.repetitions, "latency exit codes");
      for (const duration of row.latencyDurationsMs)
        assert(Number.isFinite(duration) && duration > 0 && duration <= Number.MAX_SAFE_INTEGER);
      for (const exit of row.latencyExitCodes) assert.equal(exit, cell.expectedExitCode);
      assert.equal(row.rssExitCode, cell.expectedExitCode);
      assert(Number.isSafeInteger(row.peakRssBytes) && row.peakRssBytes > 0);
      assert.equal(row.complete, true);
      hash(row.evidenceSha256);
      rows.set(key(row), row);
    }
    assert.equal(rows.size, 1728);
    records.set(cohort.variant, rows);
  }
  return { plans, records, globalHash, planHashes };
}

function describe(values: readonly number[]): Descriptive {
  const sorted = [...values].sort((left, right) => left - right);
  const quantile = (fraction: number) => sorted[Math.ceil(fraction * sorted.length) - 1]!;
  return {
    mean: mean(values),
    p50: quantile(0.5),
    p95: quantile(0.95),
    p99: quantile(0.99),
    max: sorted.at(-1)!,
    n: sorted.length,
  };
}
function moments(differences: readonly number[]) {
  const estimate = mean(differences),
    squares = differences.map((value) => (value - estimate) ** 2);
  const sum = squares.reduce((left, right) => left + right, 0),
    constant = new Set(differences).size === 1;
  const variance = constant ? 0 : sum / 23,
    error = Math.sqrt(variance / 24);
  assert(
    Number.isFinite(estimate) && Number.isFinite(variance) && Number.isFinite(error),
    "unavailable finite statistic",
  );
  return {
    estimate,
    variance,
    error,
    constant,
    share: variance > 0 ? Math.max(...squares) / sum : null,
  };
}
/** Always all sixteen values in one family, with stable endpoint-order ties. */
function rejectHolm(rows: AAResult[]) {
  assert.equal(rows.length, 16);
  for (const row of rows) assert(Number.isFinite(row.pValue) && row.pValue > 0 && row.pValue <= 1);
  const ranked = rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => a.row.pValue - b.row.pValue || a.index - b.index);
  for (let rank = 0; rank < 16; rank++) {
    if (ranked[rank]!.row.pValue > 0.05 / (16 - rank)) break;
    ranked[rank]!.row.holmRejected = true;
  }
}
export interface IndependentFamilyResult {
  assessment: Assessment;
  guards: GuardResult;
  overallStatus: "SUPPORTED_APPROXIMATELY" | "HOLD";
}

export function recomputeIndependentFamily(
  family: FamilyPlan,
  cohorts: readonly Cohort[],
): IndependentFamilyResult {
  // All input/custody/binding checks for BOTH variants finish before any MC.
  const { plans, records, globalHash, planHashes } = validateComplete(family, cohorts);
  const primaryCritical = independentT23Critical(0.05 / 16),
    contextCritical = independentT23Critical(0.05 / 32);
  const primary: PrimaryResult[] = [],
    aa: AAResult[] = [];
  const carryover: CarryoverDiagnostic[] = [],
    dominance: DominanceDiagnostic[] = [];
  const descriptiveRows: Assessment["descriptiveRows"] = [];
  for (const variant of VARIANTS) {
    const plan = plans.get(variant)!,
      rows = records.get(variant)!;
    const rowAt = (
      workload: Slot["workload"],
      lane: Slot["lane"],
      stratum: number,
      block: number,
      position: number,
    ) => {
      const row = rows.get(`${workload}/${lane}/${stratum}/${block}/${position}`);
      assert(row);
      return row;
    };
    for (const slot of plan.slots) {
      const row = rows.get(key(slot))!;
      descriptiveRows.push({
        ...structuredClone(row),
        variant,
        latencyMeanMs: mean(row.latencyDurationsMs),
      });
    }
    for (const workload of WORKLOADS)
      for (const lane of LANES) {
        const groups: number[][] = [[], []],
          observed: number[] = [];
        for (const [metricIndex, metric] of METRICS.entries()) {
          const differences: number[] = [],
            contexts: StratumContext[] = [];
          const values: Record<Role, number[]> = { A1: [], A2: [], B: [] };
          for (let stratum = 0; stratum < 24; stratum++) {
            const blockDifferences: number[] = [],
              byPosition = [0, 0, 0];
            const contributors: Contributor[] = [];
            for (let block = 0; block < 6; block++) {
              const blockRows = [0, 1, 2].map((position) =>
                rowAt(workload, lane, stratum, block, position),
              );
              const a1 = blockRows.find((row) => row.role === "A1"),
                a2 = blockRows.find((row) => row.role === "A2"),
                candidate = blockRows.find((row) => row.role === "B");
              assert(a1 && a2 && candidate, "incomplete triplet");
              const left = cost(a1, metric),
                right = cost(a2, metric),
                b = cost(candidate, metric);
              blockDifferences.push(b - (left + right) / 2);
              byPosition[candidate.position]! += right - left;
              for (const row of blockRows) {
                const value = cost(row, metric);
                assert(Number.isFinite(value));
                values[row.role].push(
                  ...(metric === "latencyMs" ? row.latencyDurationsMs : [value]),
                );
                if (row.position === 0 || row.role === "B") continue;
                const previous = blockRows[row.position - 1]!;
                contributors.push({
                  variant,
                  workload,
                  lane,
                  metric,
                  stratum,
                  block,
                  position: row.position,
                  role: row.role,
                  previousRole: previous.role,
                  context: previous.role === "B" ? "A-after-B-role" : "A-after-A-role",
                  cost: value,
                  observationKey: key(row),
                  evidenceSha256: row.evidenceSha256,
                  previousObservationKey: key(previous),
                  previousEvidenceSha256: previous.evidenceSha256,
                });
              }
            }
            differences.push(mean(blockDifferences));
            groups[metricIndex]!.push(...byPosition);
            const afterB = contributors.filter((row) => row.context === "A-after-B-role"),
              afterA = contributors.filter((row) => row.context === "A-after-A-role");
            for (const context of [afterB, afterA]) {
              assert.equal(context.length, 4);
              for (const role of ["A1", "A2"])
                assert.equal(context.filter((row) => row.role === role).length, 2);
              for (const position of [1, 2])
                assert.equal(context.filter((row) => row.position === position).length, 2);
            }
            const meanAfterB = mean(afterB.map((row) => row.cost)),
              meanAfterA = mean(afterA.map((row) => row.cost));
            contexts.push({
              stratum,
              meanAfterB,
              meanAfterA,
              difference: meanAfterB - meanAfterA,
              contributors,
            });
          }
          const endpoint = `${variant}/${workload}/${lane}/${metric}`,
            summary = moments(differences);
          const upper =
            summary.variance > 0 ? summary.estimate + primaryCritical * summary.error : null;
          assert(upper === null || Number.isFinite(upper));
          primary.push({
            variant,
            endpoint,
            metric,
            stratumDifferences: differences,
            meanDifference: summary.estimate,
            sampleVariance: summary.variance,
            standardError: summary.error,
            upperBound: upper,
            status: upper !== null && upper <= 0 ? "SUPPORTED_APPROXIMATELY" : "HOLD",
            reason:
              upper === null
                ? "Degenerate variance: inference unavailable."
                : "Independent frozen zero-margin upper bound.",
            descriptive: {
              A1: describe(values.A1),
              A2: describe(values.A2),
              B: describe(values.B),
            },
            maxCenteredSquaredShare: summary.share,
          });
          const dominanceHold = summary.share === null || summary.share > 0.25;
          dominance.push({
            endpoint,
            share: summary.share,
            threshold: 0.25,
            strictGreaterThan: true,
            stratumDifferences: [...differences],
            flag: dominanceHold ? "HOLD" : "NO_OBSERVED_DOMINANCE",
            reason: "Independent strict greater-than-one-quarter guard; unavailable share holds.",
          });
          const context = moments(contexts.map((row) => row.difference));
          const usable =
            context.variance > 0 &&
            context.error > 0 &&
            Number.isFinite(context.estimate / context.error);
          const lowerBound = usable ? context.estimate - contextCritical * context.error : null;
          const upperBound = usable ? context.estimate + contextCritical * context.error : null;
          const contextHold = context.constant
            ? contexts[0]!.difference !== 0
            : !usable || lowerBound! > 0 || upperBound! < 0;
          carryover.push({
            endpoint,
            strata: contexts,
            meanDifference: context.estimate,
            sampleVariance: context.variance,
            standardError: context.error,
            tStatistic: usable ? context.estimate / context.error : null,
            critical: contextCritical,
            lowerBound,
            upperBound,
            flag: contextHold ? "HOLD" : "NO_OBSERVED_EVIDENCE",
            reason: context.constant
              ? "Constant previous-role context has no equivalence interval."
              : "Independent approximate Bonferroni16 previous-role context.",
          });
          observed.push(groups[metricIndex]!.reduce((sum, value) => sum + value, 0));
        }
        const stream = new Stream(plan.analysisSeed, `aa/${variant}/${workload}/${lane}`),
          tails = [0, 0];
        for (let draw = 0; draw < 99_999; draw++) {
          const sums = [0, 0];
          let word = 0;
          for (let group = 0; group < 72; group++) {
            if (group % 32 === 0) word = stream.word();
            const sign = (word & 1) === 0 ? -1 : 1;
            word >>>= 1;
            sums[0]! += sign * groups[0]![group]!;
            sums[1]! += sign * groups[1]![group]!;
          }
          // Inclusive ties and the +1 numerator/denominator correction are fixed.
          for (let metric = 0; metric < 2; metric++)
            if (Math.abs(sums[metric]!) >= Math.abs(observed[metric]!)) tails[metric]!++;
        }
        for (const [index, metric] of METRICS.entries())
          aa.push({
            variant,
            endpoint: `${variant}/${workload}/${lane}/${metric}`,
            observedDifference: observed[index]! / 144,
            pValue: (1 + tails[index]!) / 100_000,
            holmRejected: false,
            draws: 99_999,
          });
      }
  }
  assert.equal(primary.length, 16);
  assert.equal(aa.length, 16);
  assert.equal(dominance.length, 16);
  assert.equal(carryover.length, 16);
  rejectHolm(aa);
  const status =
    primary.every((row) => row.status === "SUPPORTED_APPROXIMATELY") &&
    aa.every((row) => !row.holmRejected)
      ? "SUPPORTED_APPROXIMATELY"
      : "HOLD";
  const assessment: Assessment = {
    schema: POLICY.schema,
    status,
    policy: POLICY,
    tCritical: primaryCritical,
    primary,
    aa,
    globalRegistrationSha256: globalHash,
    variantPlanSha256: planHashes,
    descriptiveRows,
    limitations: LIMITATIONS,
  };
  const reasons: string[] = [];
  if (status === "HOLD") reasons.push("Underlying primary assessment is HOLD.");
  if (primary.some((row) => row.status === "HOLD") || aa.some((row) => row.holmRejected))
    reasons.push("Underlying primary/AA family has a HOLD.");
  for (let index = 0; index < 16; index++) {
    if (dominance[index]!.flag === "HOLD")
      reasons.push(`Dominance HOLD: ${primary[index]!.endpoint}`);
    if (carryover[index]!.flag === "HOLD")
      reasons.push(`Previous-role HOLD: ${primary[index]!.endpoint}`);
  }
  const overallStatus = reasons.length ? "HOLD" : "SUPPORTED_APPROXIMATELY";
  const guards: GuardResult = {
    schema: GUARD_POLICY.schema,
    policy: GUARD_POLICY,
    overallStatus,
    inputValid: true,
    underlyingStatus: status,
    reasons,
    dominance,
    carryover,
    retainedCohorts: cohorts,
    limitations: LIMITATIONS,
    diagnosticFamilies: {
      aa: "Holm16 at alpha0.05",
      carryover: "Separate approximate two-sided Bonferroni16 at alpha0.05",
      combined: "Combined diagnostic false-alarm probability is not claimed to be5%",
    },
  };
  return { assessment, guards, overallStatus };
}

/** Fixed reconciliation tolerance; p-values, discrete identities and statuses
 * remain exact. The caller validates published JSON/contracts and artifact hashes
 * first. Decision artifact SHA/byte/ID custody is deliberately the caller's audit;
 * only its derived overall/global-registration claims are statistical outputs. */
export const INDEPENDENT_NUMERIC_TOLERANCE = Object.freeze({ relative: 2e-11, absolute: 2e-8 });
function record(value: unknown, label: string): asserts value is Record<string, unknown> {
  assert(
    value !== null && typeof value === "object" && !Array.isArray(value),
    `${label}: object required`,
  );
}
function compareDerived(expected: unknown, actual: unknown, path: string) {
  const leaf = path.split("/").at(-1)!;
  if (["limitations", "reasons"].includes(leaf)) {
    assert(
      Array.isArray(actual) && Array.from(actual).every((item) => typeof item === "string"),
      `${path}: prose array required`,
    );
    return;
  }
  if (leaf === "reason" || path.includes("/diagnosticFamilies/")) {
    assert.equal(typeof actual, "string", `${path}: prose required`);
    return;
  }
  if (typeof expected === "number") {
    assert(
      typeof actual === "number" && Number.isFinite(actual) && Number.isFinite(expected),
      `${path}: finite number required`,
    );
    const discrete =
      [
        "pValue",
        "n",
        "draws",
        "strata",
        "blocks",
        "variants",
        "endpoints",
        "primaryEndpoints",
        "aaEndpoints",
        "aaDraws",
        "degreesOfFreedom",
        "stratum",
        "block",
        "position",
        "rssExitCode",
      ].includes(leaf) || path.includes("/latencyExitCodes/");
    if (discrete) assert.equal(actual, expected, `${path}: exact value mismatch`);
    else
      assert(
        Math.abs(actual - expected) <=
          Math.max(2e-8, 2e-11 * Math.max(Math.abs(actual), Math.abs(expected))),
        `${path}: numeric mismatch (${actual} versus ${expected})`,
      );
    return;
  }
  if (Array.isArray(expected)) {
    dense(actual, expected.length, path);
    for (let index = 0; index < expected.length; index++)
      compareDerived(expected[index], actual[index], `${path}/${index}`);
    return;
  }
  if (expected !== null && typeof expected === "object") {
    record(expected, path);
    record(actual, path);
    assert.deepEqual(
      Object.keys(actual).sort(),
      Object.keys(expected).sort(),
      `${path}: missing/unknown fields`,
    );
    for (const field of Object.keys(expected))
      compareDerived(expected[field], actual[field], `${path}/${field}`);
    return;
  }
  assert.equal(actual, expected, `${path}: identity/null/status mismatch`);
}
export function assertPublishedIndependent(
  derived: IndependentFamilyResult,
  publishedAssessment: unknown,
  publishedGuards: unknown,
  publishedDecision: unknown,
): void {
  compareDerived(derived.assessment, publishedAssessment, "assessment");
  compareDerived(derived.guards, publishedGuards, "guards");
  record(publishedDecision, "decision");
  assert.equal(
    publishedDecision.overallStatus,
    derived.overallStatus,
    "decision overall status mismatch",
  );
  assert.equal(
    publishedDecision.globalRegistrationSha256,
    derived.assessment.globalRegistrationSha256,
    "decision registration mismatch",
  );
}
