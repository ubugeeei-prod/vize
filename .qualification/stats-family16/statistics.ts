import { createHash, createHmac, randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

export const POLICY = Object.freeze({ strata: 24, blocks: 6, variants: 2, primaryEndpoints: 16,
  familyAlpha: 0.05, margin: 0, degreesOfFreedom: 23, aaDraws: 99_999,
  aaFamilyAlpha: 0.05, aaEndpoints: 16, schema: 'formatter-triplet-arithmetic-family16-v2' });
export const VARIANTS = ['F4', 'F5'] as const;
export type Variant = typeof VARIANTS[number];
export const WORKLOADS = ['c2', 'optional-observer'] as const;
export const LANES = ['1t', 'max'] as const;
export const ROLES = ['A1', 'A2', 'B'] as const;
export type Workload = typeof WORKLOADS[number];
export type Lane = typeof LANES[number];
export type Role = typeof ROLES[number];
export type Metric = 'latencyMs' | 'peakRssBytes';
export const PERMUTATIONS: readonly (readonly Role[])[] = [
  ['A1', 'A2', 'B'], ['A1', 'B', 'A2'], ['A2', 'A1', 'B'],
  ['A2', 'B', 'A1'], ['B', 'A1', 'A2'], ['B', 'A2', 'A1'],
];

export class ValidationError extends Error {}
function demand(ok: unknown, message: string): asserts ok {
  if (!ok) throw new ValidationError(message);
}
function seedBytes(hex: string): Buffer {
  demand(/^[0-9a-f]{64}$/.test(hex), 'seed must be 32 bytes of lowercase hex');
  return Buffer.from(hex, 'hex');
}
/** Lottery helper only: ALL FOUR family seeds must be archived before either B. */
export function lotterySeed(): string { return randomBytes(32).toString('hex'); }

/** HMAC-SHA256 counter stream; rejection sampling avoids modulo bias.
 * Independence/uniformity uses the usual cryptographic PRF assumption, not a
 * claim that a finite seed maps mathematically uniformly onto every schedule. */
export class SeedStream {
  private readonly key: Buffer;
  private readonly domain: string;
  private counter = 0n;
  private block = Buffer.alloc(0);
  private offset = 0;
  constructor(seed: string, domain: string) { this.key = seedBytes(seed); this.domain = domain; }
  uint32(): number {
    if (this.offset === this.block.length) {
      const counter = Buffer.alloc(8); counter.writeBigUInt64BE(this.counter++);
      this.block = createHmac('sha256', this.key).update(this.domain).update('\0').update(counter).digest();
      this.offset = 0;
    }
    const value = this.block.readUInt32BE(this.offset); this.offset += 4; return value;
  }
  uniformInt(n: number): number { return uniformIntFrom(n, () => this.uint32()); }
}
export function uniformIntFrom(n: number, draw: () => number): number {
  demand(Number.isSafeInteger(n) && n > 0 && n <= 0x1_0000_0000, 'invalid uniform range');
  const limit = 0x1_0000_0000 - (0x1_0000_0000 % n);
  for (;;) { const x = draw(); demand(Number.isInteger(x) && x >= 0 && x < 0x1_0000_0000, 'invalid random word');
    if (x < limit) return x % n; }
}

export interface Slot { workload: Workload; lane: Lane; stratum: number; block: number; position: number; role: Role }
export interface SourceBinding {
  baselineSourceSha: string;
  candidateSourceSha: string;
  driverSourceSha: string;
  baselineExecutableSha256: string;
  candidateExecutableSha256: string;
}
export interface VariantRegistration {
  variant: Variant;
  scheduleSeed: string;
  analysisSeed: string;
  binding: SourceBinding;
}
export interface GlobalRegistration {
  schema: typeof POLICY.schema;
  /** Frozen source/artifact/workload/config/profile protocol manifest. */
  freezeManifestSha256: string;
  analysisModuleSha256: string;
  variants: readonly VariantRegistration[];
}
export interface Cell { workload: Workload; lane: Lane; repetitions: number; expectedExitCode: number }
export interface VariantPlan {
  schema: typeof POLICY.schema;
  variant: Variant;
  globalRegistrationSha256: string;
  scheduleSeed: string;
  analysisSeed: string;
  binding: SourceBinding;
  freezeManifestSha256: string;
  analysisModuleSha256: string;
  /** Actual host CPU/affinity/root policy/calibration receipts, frozen before OWN B. */
  hostManifestSha256: string;
  cells: readonly Cell[];
  slots: readonly Slot[];
}
export interface FamilyPlan {
  schema: typeof POLICY.schema;
  registration: GlobalRegistration;
  variants: readonly VariantPlan[];
}
function hexDigest(value: string): boolean { return /^[0-9a-f]{64}$/.test(value); }
function sourceSha(value: string): boolean { return /^[0-9a-f]{40}$/.test(value); }
function cellKey(w: Workload, l: Lane): string { return `${w}/${l}`; }
function slotKey(s: Slot): string { return `${cellKey(s.workload, s.lane)}/${s.stratum}/${s.block}/${s.position}`; }
function scheduledSlots(seed: string): Slot[] {
  seedBytes(seed);
  const result: Slot[] = [];
  for (const workload of WORKLOADS) for (const lane of LANES) for (let stratum = 0; stratum < POLICY.strata; stratum++) {
    const stream = new SeedStream(seed, `schedule/${cellKey(workload, lane)}/${stratum}`);
    const order = [0, 1, 2, 3, 4, 5];
    for (let i = order.length - 1; i > 0; i--) {
      const j = stream.uniformInt(i + 1); [order[i], order[j]] = [order[j]!, order[i]!];
    }
    order.forEach((permutation, block) => PERMUTATIONS[permutation]!.forEach((role, position) => {
      result.push({ workload, lane, stratum, block, position, role });
    }));
  }
  return result;
}
function validateBinding(binding: SourceBinding): void {
  demand(sourceSha(binding.baselineSourceSha) && sourceSha(binding.candidateSourceSha) && sourceSha(binding.driverSourceSha), 'exact base/candidate/driver source SHAs required');
  demand(hexDigest(binding.baselineExecutableSha256) && hexDigest(binding.candidateExecutableSha256), 'exact executable hashes required');
  demand(binding.baselineSourceSha !== binding.candidateSourceSha, 'causal variant must differ from base source');
}
export function validateGlobalRegistration(registration: GlobalRegistration): void {
  demand(registration.schema === POLICY.schema, 'wrong global schema');
  demand(hexDigest(registration.freezeManifestSha256) && hexDigest(registration.analysisModuleSha256), 'missing global manifest/module hashes');
  demand(registration.variants.length === 2, 'both registered variants required');
  const variants = new Set<Variant>(), seeds = new Set<string>();
  for (const r of registration.variants) {
    demand(VARIANTS.includes(r.variant) && !variants.has(r.variant), 'missing/unknown/duplicate registered variant'); variants.add(r.variant);
    validateBinding(r.binding);
    for (const seed of [r.scheduleSeed, r.analysisSeed]) {
      seedBytes(seed); demand(!seeds.has(seed), 'all four lottery seeds must be independently drawn without reuse'); seeds.add(seed);
    }
  }
  const [a, b] = registration.variants;
  demand(a!.binding.baselineSourceSha === b!.binding.baselineSourceSha, 'variants must use the same frozen base source');
  demand(a!.binding.baselineExecutableSha256 === b!.binding.baselineExecutableSha256, 'variants must use the same frozen base executable bytes');
  demand(a!.binding.driverSourceSha === b!.binding.driverSourceSha, 'variants must use the same frozen driver source');
  demand(a!.binding.candidateSourceSha !== b!.binding.candidateSourceSha, 'F4/F5 candidate sources must be distinct');
}
export function createGlobalRegistration(input: Omit<GlobalRegistration, 'schema'>): GlobalRegistration {
  const registration = { ...structuredClone(input), schema: POLICY.schema };
  validateGlobalRegistration(registration); return registration;
}
export function globalRegistrationBytes(registration: GlobalRegistration): string {
  validateGlobalRegistration(registration); return `${JSON.stringify({ policy: POLICY, registration }, null, 2)}\n`;
}
export function createVariantPlan(registration: GlobalRegistration, variant: Variant,
  host: { hostManifestSha256: string; cells: readonly Cell[] }): VariantPlan {
  validateGlobalRegistration(registration);
  const entry = registration.variants.find(r => r.variant === variant);
  demand(entry, 'unknown variant');
  const plan: VariantPlan = { schema: POLICY.schema, ...structuredClone(entry),
    globalRegistrationSha256: sha256(globalRegistrationBytes(registration)),
    freezeManifestSha256: registration.freezeManifestSha256,
    analysisModuleSha256: registration.analysisModuleSha256, ...structuredClone(host),
    slots: scheduledSlots(entry.scheduleSeed) };
  validateVariantPlan(plan); return plan;
}
export function validateVariantPlan(plan: VariantPlan): void {
  demand(plan.schema === POLICY.schema, 'wrong plan schema');
  demand(VARIANTS.includes(plan.variant), 'unknown plan variant');
  validateBinding(plan.binding);
  seedBytes(plan.scheduleSeed); seedBytes(plan.analysisSeed);
  demand(plan.scheduleSeed !== plan.analysisSeed, 'independent schedule and analysis lotteries required');
  demand(hexDigest(plan.freezeManifestSha256) && hexDigest(plan.analysisModuleSha256) && hexDigest(plan.hostManifestSha256) && hexDigest(plan.globalRegistrationSha256), 'missing frozen global/host/module hash');
  demand(plan.cells.length === 4, 'exactly four cells required');
  const cells = new Set<string>();
  for (const c of plan.cells) {
    demand(WORKLOADS.includes(c.workload) && LANES.includes(c.lane), 'unknown cell');
    const key = cellKey(c.workload, c.lane); demand(!cells.has(key), 'duplicate cell'); cells.add(key);
    demand(Number.isInteger(c.repetitions) && c.repetitions >= 1 && c.repetitions <= 128, 'invalid fixed repetitions');
    demand(Number.isInteger(c.expectedExitCode) && c.expectedExitCode >= 0 && c.expectedExitCode <= 255, 'invalid expected exit');
  }
  const expected = scheduledSlots(plan.scheduleSeed);
  demand(plan.slots.length === expected.length, 'incomplete schedule');
  expected.forEach((s, i) => demand(JSON.stringify(plan.slots[i]) === JSON.stringify(s), 'schedule differs from frozen seeded realization'));
}
export function variantPlanBytes(plan: VariantPlan): string { validateVariantPlan(plan); return `${JSON.stringify({ policy: POLICY, plan }, null, 2)}\n`; }
export function sha256(bytes: string): string { return createHash('sha256').update(bytes).digest('hex'); }
async function archiveExclusive(path: string, bytes: string): Promise<string> {
  await writeFile(path, bytes, { flag: 'wx', mode: 0o444 }); return sha256(bytes);
}
/** Global sources, binary bytes, module and all four seeds precede EITHER B. */
export async function archiveGlobalRegistration(path: string, registration: GlobalRegistration, neitherBHasStarted: boolean): Promise<string> {
  demand(neitherBHasStarted === true, 'global registration must be archived before either B');
  return archiveExclusive(path, globalRegistrationBytes(registration));
}
/** Host calibration/CPU schedule freeze precedes this variant's OWN B. */
export async function archiveVariantPlan(path: string, plan: VariantPlan, ownBHasNotStarted: boolean): Promise<string> {
  demand(ownBHasNotStarted === true, 'variant plan must be archived before own B');
  return archiveExclusive(path, variantPlanBytes(plan));
}
export function validateFamilyPlan(family: FamilyPlan): void {
  demand(family.schema === POLICY.schema, 'wrong family schema'); validateGlobalRegistration(family.registration);
  demand(family.variants.length === 2, 'both complete variant plans required');
  const seen = new Set<Variant>(), registrationHash = sha256(globalRegistrationBytes(family.registration));
  for (const plan of family.variants) {
    validateVariantPlan(plan);
    demand(!seen.has(plan.variant), 'duplicate variant plan'); seen.add(plan.variant);
    const expected = family.registration.variants.find(r => r.variant === plan.variant)!;
    demand(plan.globalRegistrationSha256 === registrationHash, 'variant is bound to another global registration');
    demand(plan.scheduleSeed === expected.scheduleSeed && plan.analysisSeed === expected.analysisSeed, 'variant changed globally registered seeds');
    demand(JSON.stringify(plan.binding) === JSON.stringify(expected.binding), 'variant changed globally registered source/driver/binary binding');
    demand(plan.freezeManifestSha256 === family.registration.freezeManifestSha256 && plan.analysisModuleSha256 === family.registration.analysisModuleSha256, 'variant changed globally registered manifest/module');
  }
}
export function createFamilyPlan(registration: GlobalRegistration, variants: readonly VariantPlan[]): FamilyPlan {
  const family: FamilyPlan = { schema: POLICY.schema, registration: structuredClone(registration), variants: structuredClone(variants) };
  validateFamilyPlan(family); return family;
}
/** Reconciliation archive only. It never retroactively establishes preregistration. */
export async function archiveFamilyPlan(path: string, family: FamilyPlan): Promise<string> {
  validateFamilyPlan(family); return archiveExclusive(path, `${JSON.stringify({ policy: POLICY, family }, null, 2)}\n`);
}

export interface Observation extends Slot {
  /** One constituent duration for EVERY normal latency invocation. */
  latencyDurationsMs: readonly number[];
  latencyExitCodes: readonly number[];
  peakRssBytes: number;
  rssExitCode: number;
  complete: boolean;
  /** Hash-addressed index retaining raw streams/status/files/env/affinity/root receipts. */
  evidenceSha256: string;
}
export interface Custody {
  globalRegistrationSha256: string;
  variantPlanSha256: string;
  globalRegistrationArchivedBeforeEitherB: boolean;
  sourceDriverAndArtifactsVerified: boolean;
  completeRawEvidence: boolean;
  completeCorrectness: boolean;
  allFilesUnchanged: boolean;
  executableHashesVerifiedBeforeAndAfter: boolean;
  sourceProfileWorkloadsAffinityAndRootsVerified: boolean;
  noCompilationInsideMeasurement: boolean;
  scheduleArchivedBeforeB: boolean;
  noCarryoverAssumptionAccepted: boolean;
  cltAndNoDominantStratumAssumptionsAccepted: boolean;
}
const CUSTODY_FLAGS = ['completeRawEvidence', 'completeCorrectness', 'allFilesUnchanged',
  'executableHashesVerifiedBeforeAndAfter', 'sourceProfileWorkloadsAffinityAndRootsVerified',
  'noCompilationInsideMeasurement', 'scheduleArchivedBeforeB', 'noCarryoverAssumptionAccepted',
  'cltAndNoDominantStratumAssumptionsAccepted', 'globalRegistrationArchivedBeforeEitherB',
  'sourceDriverAndArtifactsVerified'] as const satisfies readonly (keyof Custody)[];
function validatedObservations(plan: VariantPlan, observations: readonly Observation[], custody: Custody): Map<string, Observation> {
  validateVariantPlan(plan);
  demand(custody.globalRegistrationSha256 === plan.globalRegistrationSha256, 'wrong globally archived registration hash');
  demand(custody.variantPlanSha256 === sha256(variantPlanBytes(plan)), 'wrong archived variant plan hash');
  for (const name of CUSTODY_FLAGS) demand(custody[name] === true, `custody/assumption unavailable: ${name}`);
  demand(observations.length === plan.slots.length, 'missing or extra observations');
  const expected = new Map(plan.slots.map(s => [slotKey(s), s]));
  const records = new Map<string, Observation>();
  for (const o of observations) {
    const key = slotKey(o), slot = expected.get(key);
    demand(slot && slot.role === o.role, `unknown slot or wrong role: ${key}`);
    demand(!records.has(key), `duplicate observation: ${key}`);
    const config = plan.cells.find(c => c.workload === o.workload && c.lane === o.lane)!;
    demand(o.complete === true && hexDigest(o.evidenceSha256), `incomplete evidence: ${key}`);
    demand(Array.isArray(o.latencyDurationsMs) && Array.isArray(o.latencyExitCodes) && o.latencyDurationsMs.length === config.repetitions && o.latencyExitCodes.length === config.repetitions, `incomplete repetitions: ${key}`);
    // Array.from materializes holes: Array.every alone silently skips missing samples.
    demand(Array.from(o.latencyDurationsMs).every(x => Number.isFinite(x) && x > 0 && x <= Number.MAX_SAFE_INTEGER), `invalid duration: ${key}`);
    demand(Array.from(o.latencyExitCodes).every(x => x === config.expectedExitCode) && o.rssExitCode === config.expectedExitCode, `unexpected exit: ${key}`);
    demand(Number.isSafeInteger(o.peakRssBytes) && o.peakRssBytes > 0, `invalid RSS: ${key}`);
    records.set(key, o);
  }
  demand(records.size === expected.size, 'incomplete slot coverage'); return records;
}

// Lanczos log-gamma and the incomplete-beta continued fraction, evaluated in
// log space. Student t survival = I_(nu/(nu+t²))(nu/2,1/2)/2 (NIST DLMF 8.17).
function logGamma(z: number): number {
  const c = [676.5203681218851, -1259.1392167224028, 771.3234287776531,
    -176.6150291621406, 12.507343278686905, -0.13857109526572012,
    9.984369578019572e-6, 1.5056327351493116e-7];
  if (z < .5) return Math.log(Math.PI) - Math.log(Math.sin(Math.PI * z)) - logGamma(1 - z);
  z -= 1; let x = .99999999999980993; c.forEach((v, i) => { x += v / (z + i + 1); });
  const t = z + 7.5; return .5 * Math.log(2 * Math.PI) + (z + .5) * Math.log(t) - t + Math.log(x);
}
function betaFraction(a: number, b: number, x: number): number {
  const tiny = 1e-300, ab = a + b, ap = a + 1, am = a - 1;
  let c = 1, d = 1 - ab * x / ap;
  if (Math.abs(d) < tiny) d = tiny; d = 1 / d; let h = d;
  for (let m = 1; m <= 10000; m++) {
    const m2 = 2 * m; let aa = m * (b - m) * x / ((am + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c; if (Math.abs(c) < tiny) c = tiny; d = 1 / d; h *= d * c;
    aa = -(a + m) * (ab + m) * x / ((a + m2) * (ap + m2));
    d = 1 + aa * d; if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c; if (Math.abs(c) < tiny) c = tiny; d = 1 / d;
    const delta = d * c; h *= delta;
    if (Math.abs(delta - 1) < 2e-14) return h;
  }
  throw new ValidationError('incomplete beta did not converge');
}
function regularizedBeta(x: number, a: number, b: number): number {
  if (x === 0 || x === 1) return x;
  const factor = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log1p(-x));
  return x < (a + 1) / (a + b + 2)
    ? factor * betaFraction(a, b, x) / a
    : 1 - factor * betaFraction(b, a, 1 - x) / b;
}
export function tSurvivalPositive(t: number, df: number): number {
  demand(Number.isFinite(t) && t >= 0 && Number.isFinite(df) && df > 0, 'invalid t/df');
  return .5 * regularizedBeta(df / (df + t * t), df / 2, .5);
}
/** Numerical t quantile, NOT a proof that the finite-H statistic is t distributed. */
export function tCritical(tail: number, df: number): number {
  demand(tail > 0 && tail < .5 && Number.isFinite(df) && df > 0, 'invalid tail/df');
  let low = 0, high = 1;
  while (tSurvivalPositive(high, df) > tail) { high *= 2; demand(Number.isFinite(high * high), 't bracket overflow'); }
  for (let i = 0; i < 80; i++) { const mid = (low + high) / 2; if (tSurvivalPositive(mid, df) > tail) low = mid; else high = mid; }
  return high;
}
const CRITICAL = tCritical(POLICY.familyAlpha / POLICY.primaryEndpoints, POLICY.degreesOfFreedom);
function mean(xs: readonly number[]): number { return xs.reduce((a, b) => a + b, 0) / xs.length; }
export interface Descriptive { mean: number; p50: number; p95: number; p99: number; max: number; n: number }
function describe(xs: readonly number[]): Descriptive {
  const sorted = [...xs].sort((a, b) => a - b);
  const q = (p: number): number => sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)]!;
  return { mean: mean(xs), p50: q(.5), p95: q(.95), p99: q(.99), max: sorted.at(-1)!, n: xs.length };
}
export interface PrimaryResult {
  variant: Variant; endpoint: string; metric: Metric; stratumDifferences: number[]; meanDifference: number;
  sampleVariance: number; standardError: number; upperBound: number | null;
  status: 'SUPPORTED_APPROXIMATELY' | 'HOLD'; reason: string;
  /** Descriptive invocation-cost summaries; no tail/maximum equivalence claim. */
  descriptive: Record<Role, Descriptive>;
  maxCenteredSquaredShare: number | null;
}
export interface AAResult { variant: Variant; endpoint: string; observedDifference: number; pValue: number; holmRejected: boolean; draws: number }
export function holmReject(pValues: readonly number[], alpha: number): boolean[] {
  demand(alpha > 0 && alpha < 1 && pValues.every(p => p > 0 && p <= 1), 'invalid Holm inputs');
  const order = pValues.map((p, i) => ({ p, i })).sort((a, b) => a.p - b.p);
  const rejected = pValues.map(() => false);
  for (let rank = 0; rank < order.length; rank++) { const x = order[rank]!;
    if (x.p > alpha / (order.length - rank)) break; rejected[x.i] = true; }
  return rejected;
}
export interface Assessment {
  schema: typeof POLICY.schema; status: 'SUPPORTED_APPROXIMATELY' | 'HOLD';
  policy: typeof POLICY; tCritical: number; primary: PrimaryResult[]; aa: AAResult[];
  globalRegistrationSha256: string;
  variantPlanSha256: Record<Variant, string>;
  /** Every role and constituent retained; no trimming/averaging away raw rows. */
  descriptiveRows: (Observation & { variant: Variant; latencyMeanMs: number })[];
  limitations: readonly string[];
}
export const LIMITATIONS = [
  'Approximate finite-cohort arithmetic-mean evidence; no finite-sample distribution-free guarantee.',
  'Requires no assignment-dependent carryover/interference, independent stratum lotteries, and CLT/no-dominant-stratum conditions.',
  'Expectation-conservative variance does not establish finite-sample confidence coverage; observed diagnostics cannot verify unseen tails.',
  'Scope is the registered workload/config/lane and observed host/period. Tails/maxima are descriptive only.',
  'A-label non-rejection is not zero-margin equivalence, and does not validate carryover assumptions.',
  'F4/F5 are one sixteen-endpoint family; no partial-cohort support or cross-host/variant median subtraction is allowed.',
  'Global policy/source/driver/binary/seeds precede either B; each exact host/calibration variant plan precedes its own B.',
  'All outcomes must be retained. No trimming, pooling old campaigns, favorable reruns, or post-data method/threshold changes.',
] as const;
function analyzeVariant(plan: VariantPlan, records: Map<string, Observation>): { primary: PrimaryResult[]; aa: AAResult[] } {
  const primary: PrimaryResult[] = [], aa: AAResult[] = [];
  for (const workload of WORKLOADS) for (const lane of LANES) {
    const groups: number[][] = [[], []], observedAA: number[] = [];
    for (const [metricIndex, metric] of (['latencyMs', 'peakRssBytes'] as const).entries()) {
      const strata: number[] = [], values: Record<Role, number[]> = { A1: [], A2: [], B: [] };
      for (let h = 0; h < POLICY.strata; h++) {
        const diffs: number[] = [], conditionalGroups = [0, 0, 0];
        for (let b = 0; b < POLICY.blocks; b++) {
          const costs: Partial<Record<Role, number>> = {}; let bPosition = -1;
          for (let p = 0; p < 3; p++) {
            const o = records.get(`${cellKey(workload, lane)}/${h}/${b}/${p}`)!;
            const cost = metric === 'latencyMs' ? mean(o.latencyDurationsMs) : o.peakRssBytes;
            demand(Number.isFinite(cost), 'nonfinite aggregate cost'); costs[o.role] = cost;
            if (o.role === 'B') bPosition = p;
            values[o.role].push(...(metric === 'latencyMs' ? o.latencyDurationsMs : [cost]));
          }
          diffs.push(costs.B! - (costs.A1! + costs.A2!) / 2);
          conditionalGroups[bPosition]! += costs.A2! - costs.A1!;
        }
        strata.push(mean(diffs)); groups[metricIndex]!.push(...conditionalGroups);
      }
      const estimate = mean(strata), squared = strata.map(x => (x - estimate) ** 2);
      // Repeated identical floating values must not acquire artificial variance
      // from rounding their sum/mean (e.g. 24 repeats of a non-integer value).
      const variance = new Set(strata).size === 1 ? 0 : squared.reduce((a, b) => a + b, 0) / (POLICY.strata - 1);
      demand(Number.isFinite(variance), 'nonfinite variance');
      const se = Math.sqrt(variance / POLICY.strata), upper = variance > 0 ? estimate + CRITICAL * se : null;
      demand(upper === null || Number.isFinite(upper), 'nonfinite upper bound');
      const supported = upper !== null && upper <= POLICY.margin;
      const endpoint = `${plan.variant}/${cellKey(workload, lane)}/${metric}`;
      primary.push({ variant: plan.variant, endpoint, metric, stratumDifferences: strata, meanDifference: estimate,
        sampleVariance: variance, standardError: se, upperBound: upper,
        status: supported ? 'SUPPORTED_APPROXIMATELY' : 'HOLD',
        reason: upper === null ? 'Degenerate variance: CLT-based inference unavailable.' : supported ? 'Approximate upper bound is at or below the frozen zero margin.' : 'Approximate upper bound exceeds the frozen zero margin.',
        descriptive: { A1: describe(values.A1), A2: describe(values.A2), B: describe(values.B) },
        maxCenteredSquaredShare: variance > 0 ? Math.max(...squared) / squared.reduce((a, b) => a + b, 0) : null });
      observedAA.push(groups[metricIndex]!.reduce((a, b) => a + b, 0));
    }
    // Conditional on B positions, each pair of blocks sharing a B position can
    // exchange its two A-label orderings. There are 3 independent signs/stratum.
    const stream = new SeedStream(plan.analysisSeed, `aa/${plan.variant}/${cellKey(workload, lane)}`);
    const tails = [0, 0];
    for (let draw = 0; draw < POLICY.aaDraws; draw++) {
      const sums = [0, 0]; let word = 0;
      for (let g = 0; g < POLICY.strata * 3; g++) {
        if (g % 32 === 0) word = stream.uint32();
        const sign = (word & 1) === 0 ? -1 : 1; word >>>= 1;
        for (let m = 0; m < 2; m++) sums[m]! += sign * groups[m]![g]!;
      }
      for (let m = 0; m < 2; m++) if (Math.abs(sums[m]!) >= Math.abs(observedAA[m]!)) tails[m]!++;
    }
    for (const [m, metric] of (['latencyMs', 'peakRssBytes'] as const).entries()) {
      aa.push({ variant: plan.variant, endpoint: `${plan.variant}/${cellKey(workload, lane)}/${metric}`,
        observedDifference: observedAA[m]! / (POLICY.blocks * POLICY.strata),
        pValue: (1 + tails[m]!) / (POLICY.aaDraws + 1), holmRejected: false, draws: POLICY.aaDraws });
    }
  }
  return { primary, aa };
}
export interface Cohort { variant: Variant; observations: readonly Observation[]; custody: Custody }
/** Only complete F4+F5 families can produce a supported assessment. All inputs
 * are validated before Monte Carlo analysis; callers map ValidationError to HOLD. */
export function analyzeFamily(family: FamilyPlan, cohorts: readonly Cohort[]): Assessment {
  validateFamilyPlan(family);
  demand(cohorts.length === 2, 'missing or extra cohort: both jobs required');
  const seen = new Set<Variant>(), records = new Map<Variant, Map<string, Observation>>();
  for (const cohort of cohorts) {
    demand(VARIANTS.includes(cohort.variant) && !seen.has(cohort.variant), 'unknown/duplicate cohort variant'); seen.add(cohort.variant);
    const plan = family.variants.find(p => p.variant === cohort.variant);
    demand(plan, 'unregistered cohort variant');
    records.set(cohort.variant, validatedObservations(plan, cohort.observations, cohort.custody));
  }
  const primary: PrimaryResult[] = [], aa: AAResult[] = [];
  const descriptiveRows: Assessment['descriptiveRows'] = [];
  const planHashes = {} as Record<Variant, string>;
  for (const variant of VARIANTS) {
    const plan = family.variants.find(p => p.variant === variant)!;
    const raw = records.get(variant)!;
    const result = analyzeVariant(plan, raw); primary.push(...result.primary); aa.push(...result.aa);
    planHashes[variant] = sha256(variantPlanBytes(plan));
    for (const slot of plan.slots) {
      const row = raw.get(slotKey(slot))!;
      descriptiveRows.push({ ...structuredClone(row), variant, latencyMeanMs: mean(row.latencyDurationsMs) });
    }
  }
  demand(primary.length === POLICY.primaryEndpoints && aa.length === POLICY.aaEndpoints, 'incomplete inference family');
  // ONE global family correction: never separate eight-test Holm adjustments.
  const rejected = holmReject(aa.map(x => x.pValue), POLICY.aaFamilyAlpha);
  aa.forEach((x, i) => { x.holmRejected = rejected[i]!; });
  return { schema: POLICY.schema, policy: POLICY, tCritical: CRITICAL, primary, aa,
    globalRegistrationSha256: sha256(globalRegistrationBytes(family.registration)),
    variantPlanSha256: planHashes, descriptiveRows,
    status: primary.every(x => x.status === 'SUPPORTED_APPROXIMATELY') && aa.every(x => !x.holmRejected) ? 'SUPPORTED_APPROXIMATELY' : 'HOLD',
    limitations: LIMITATIONS };
}
