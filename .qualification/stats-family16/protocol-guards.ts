/** Prospective deterministic HOLD guards only. No analyzer/MC/entropy/CLI call.
 * Place beside an unchanged 8b7 statistics.ts; supply that exact imported API. */
import { isDeepStrictEqual } from 'node:util';
import type { Assessment, Cohort, Custody, FamilyPlan, Metric, Observation, Role,
  Slot, Variant } from './statistics.ts';

export type FrozenAPI = Pick<typeof import('./statistics.ts'), 'POLICY' | 'validateFamilyPlan'
  | 'globalRegistrationBytes' | 'variantPlanBytes' | 'sha256' | 'tCritical' | 'holmReject'>;
export const ANALYSIS_SHA256 = '8b7e5db21f3d8bf746f9449918311a24e2e47ef66ebbdac0ff2408afb817f36e';
export const GUARD_POLICY = Object.freeze({ schema: 'formatter-protocol-guards-v1',
  endpoints: 16, strata: 24, blocks: 6, dominanceThreshold: 1 / 4,
  carryoverFamilyAlpha: .05, carryoverTail: .05 / (2 * 16), degreesOfFreedom: 23 });
const VARIANTS = ['F4', 'F5'] as const, WORKLOADS = ['c2', 'optional-observer'] as const;
const LANES = ['1t', 'max'] as const, METRICS = ['latencyMs', 'peakRssBytes'] as const;
const SLOT_FIELDS = ['workload', 'lane', 'stratum', 'block', 'position', 'role'] as const;
const ROW_FIELDS = [...SLOT_FIELDS, 'latencyDurationsMs', 'latencyExitCodes', 'peakRssBytes',
  'rssExitCode', 'complete', 'evidenceSha256'] as const;
const CUSTODY_FLAGS = ['completeRawEvidence', 'completeCorrectness', 'allFilesUnchanged',
  'executableHashesVerifiedBeforeAndAfter', 'sourceProfileWorkloadsAffinityAndRootsVerified',
  'noCompilationInsideMeasurement', 'scheduleArchivedBeforeB', 'noCarryoverAssumptionAccepted',
  'cltAndNoDominantStratumAssumptionsAccepted', 'globalRegistrationArchivedBeforeEitherB',
  'sourceDriverAndArtifactsVerified'] as const satisfies readonly (keyof Custody)[];
const EXPECTED_POLICY = { strata: 24, blocks: 6, variants: 2, primaryEndpoints: 16,
  familyAlpha: .05, margin: 0, degreesOfFreedom: 23, aaDraws: 99999,
  aaFamilyAlpha: .05, aaEndpoints: 16, schema: 'formatter-triplet-arithmetic-family16-v2' };

function demand(ok: unknown, message: string): asserts ok { if (!ok) throw new Error(message); }
function object(value: unknown, name: string): asserts value is Record<string, unknown> {
  demand(value !== null && typeof value === 'object' && !Array.isArray(value), `${name}: object required`);
}
function exactKeys(value: object, fields: readonly string[], name: string): void {
  demand(isDeepStrictEqual(Object.keys(value).sort(), [...fields].sort()), `${name}: missing/unknown fields`);
}
function denseArray(value: unknown, name: string): asserts value is unknown[] {
  demand(Array.isArray(value), `${name}: array required`);
  demand(Array.from({ length: value.length }, (_, i) => Object.hasOwn(value, i)).every(Boolean), `${name}: sparse array`);
}
const isHash = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const mean = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0) / values.length;
const key = (s: Slot): string => `${s.workload}/${s.lane}/${s.stratum}/${s.block}/${s.position}`;
const cost = (row: Observation, metric: Metric): number => metric === 'latencyMs' ? mean(row.latencyDurationsMs) : row.peakRssBytes;

export interface Contributor {
  variant: Variant; workload: Slot['workload']; lane: Slot['lane']; metric: Metric;
  stratum: number; block: number; position: number; role: 'A1' | 'A2';
  previousRole: Role; context: 'A-after-B-role' | 'A-after-A-role'; cost: number;
  observationKey: string; evidenceSha256: string;
  previousObservationKey: string; previousEvidenceSha256: string;
}
export interface StratumContext {
  stratum: number; meanAfterB: number; meanAfterA: number; difference: number;
  contributors: Contributor[];
}
export interface CarryoverDiagnostic {
  endpoint: string; strata: StratumContext[]; meanDifference: number; sampleVariance: number;
  standardError: number; tStatistic: number | null; critical: number;
  lowerBound: number | null; upperBound: number | null;
  flag: 'HOLD' | 'NO_OBSERVED_EVIDENCE'; reason: string;
}
export interface DominanceDiagnostic {
  endpoint: string; share: number | null; threshold: number; strictGreaterThan: true;
  stratumDifferences: number[]; flag: 'HOLD' | 'NO_OBSERVED_DOMINANCE'; reason: string;
}
export interface GuardInput { family: FamilyPlan; cohorts: readonly Cohort[]; primaryAssessment: Assessment }
export interface GuardResult {
  schema: typeof GUARD_POLICY.schema; policy: typeof GUARD_POLICY;
  overallStatus: 'HOLD' | 'SUPPORTED_APPROXIMATELY'; inputValid: boolean;
  underlyingStatus: unknown; reasons: string[];
  dominance: DominanceDiagnostic[]; carryover: CarryoverDiagnostic[];
  /** Rejected rows are retained too; no filtering or corrected candidate costs. */
  retainedCohorts: unknown;
  diagnosticFamilies: { aa: string; carryover: string; combined: string };
  limitations: readonly string[];
}
export const LIMITATIONS = [
  'HOLD diagnostics do not prove CLT, no carryover/interference, or absence of unseen rare tails.',
  'Previous-ROLE context compares A costs after B versus A within a block; role RSS follows that A role\'s own latency session.',
  'The context contrast can miss long-history, cross-block/stratum, candidate-side, transient, and cancelling effects.',
  'Carryover t intervals are approximate under independent-stratum/moment assumptions; constant-zero contexts have no equivalence interval.',
  'A/A Holm16 and carryover Bonferroni16 are separate diagnostic families; their combined false-alarm probability is not claimed to be 5%.',
  'Additional HOLD gates never override an underlying HOLD. No observations are discarded and no offsets are subtracted from candidate costs.',
] as const;
export function dominanceDecision(share: number | null): boolean {
  return share === null || !Number.isFinite(share) || share < 0 || share > 1 || share > GUARD_POLICY.dominanceThreshold;
}

function validated(input: unknown, api: FrozenAPI) {
  object(input, 'input'); exactKeys(input, ['family', 'cohorts', 'primaryAssessment'], 'input');
  demand(isDeepStrictEqual(api.POLICY, EXPECTED_POLICY), 'wrong frozen family16 API policy');
  const family = input.family as FamilyPlan; api.validateFamilyPlan(family);
  demand(family.registration.analysisModuleSha256 === ANALYSIS_SHA256, 'wrong frozen analysis module binding');
  denseArray(input.cohorts, 'cohorts'); demand(input.cohorts.length === 2, 'both complete cohorts required');
  const cohorts = input.cohorts as unknown as readonly Cohort[];
  const registrationHash = api.sha256(api.globalRegistrationBytes(family.registration));
  const seen = new Set<Variant>(), records = new Map<Variant, Map<string, Observation>>();
  const expectedDescriptiveRows: Assessment['descriptiveRows'] = [];
  const planHashes = {} as Record<Variant, string>;
  for (const cohort of cohorts) {
    object(cohort, 'cohort'); exactKeys(cohort, ['variant', 'observations', 'custody'], 'cohort');
    demand(VARIANTS.includes(cohort.variant) && !seen.has(cohort.variant), 'unknown/duplicate variant'); seen.add(cohort.variant);
    const plan = family.variants.find(p => p.variant === cohort.variant); demand(plan, 'unregistered variant');
    planHashes[cohort.variant] = api.sha256(api.variantPlanBytes(plan));
    object(cohort.custody, 'custody');
    exactKeys(cohort.custody, ['globalRegistrationSha256', 'variantPlanSha256', ...CUSTODY_FLAGS], 'custody');
    demand(cohort.custody.globalRegistrationSha256 === registrationHash && cohort.custody.variantPlanSha256 === planHashes[cohort.variant], 'wrong custody archive binding');
    for (const flag of CUSTODY_FLAGS) demand(cohort.custody[flag] === true, `unavailable custody: ${flag}`);
    denseArray(cohort.observations, 'observations'); demand(cohort.observations.length === plan.slots.length, 'incomplete observation count');
    const expected = new Map(plan.slots.map(s => [key(s), s])), rows = new Map<string, Observation>();
    for (const row of cohort.observations) {
      object(row, 'observation'); exactKeys(row, ROW_FIELDS, 'observation');
      const slotKey = key(row), slot = expected.get(slotKey); demand(slot && !rows.has(slotKey), 'unknown/duplicate observation slot');
      for (const field of SLOT_FIELDS) demand(row[field] === slot[field], `wrong slot field: ${field}`);
      const cell = plan.cells.find(c => c.workload === row.workload && c.lane === row.lane)!;
      denseArray(row.latencyDurationsMs, 'latency durations'); denseArray(row.latencyExitCodes, 'latency statuses');
      demand(row.latencyDurationsMs.length === cell.repetitions && row.latencyExitCodes.length === cell.repetitions, 'incomplete constituents');
      demand(row.latencyDurationsMs.every(x => Number.isFinite(x) && x > 0 && x <= Number.MAX_SAFE_INTEGER), 'invalid constituent duration');
      demand(row.latencyExitCodes.every(x => x === cell.expectedExitCode) && row.rssExitCode === cell.expectedExitCode, 'unexpected actual status');
      demand(row.complete === true && isHash(row.evidenceSha256), 'incomplete row custody');
      demand(Number.isSafeInteger(row.peakRssBytes) && row.peakRssBytes > 0, 'invalid RSS'); rows.set(slotKey, row);
    }
    demand(rows.size === expected.size, 'incomplete slot coverage'); records.set(cohort.variant, rows);
  }
  for (const variant of VARIANTS) {
    const plan = family.variants.find(p => p.variant === variant)!, rows = records.get(variant)!;
    for (const slot of plan.slots) { const row = rows.get(key(slot))!;
      expectedDescriptiveRows.push({ ...structuredClone(row), variant, latencyMeanMs: mean(row.latencyDurationsMs) }); }
  }
  object(input.primaryAssessment, 'assessment');
  exactKeys(input.primaryAssessment, ['schema', 'status', 'policy', 'tCritical', 'primary', 'aa',
    'globalRegistrationSha256', 'variantPlanSha256', 'descriptiveRows', 'limitations'], 'assessment');
  const assessment = input.primaryAssessment as unknown as Assessment;
  demand(assessment.schema === api.POLICY.schema && isDeepStrictEqual(assessment.policy, api.POLICY), 'wrong assessment policy/schema');
  demand(assessment.status === 'HOLD' || assessment.status === 'SUPPORTED_APPROXIMATELY', 'unknown underlying status');
  demand(assessment.globalRegistrationSha256 === registrationHash && isDeepStrictEqual(assessment.variantPlanSha256, planHashes), 'assessment source/plan binding mismatch');
  demand(isDeepStrictEqual(assessment.descriptiveRows, expectedDescriptiveRows), 'assessment does not retain exactly these complete raw observations');
  denseArray(assessment.primary, 'primary endpoints'); denseArray(assessment.aa, 'AA endpoints');
  demand(assessment.primary.length === 16 && assessment.aa.length === 16, 'complete sixteen-endpoint families required');
  demand(assessment.tCritical === api.tCritical(.05 / 16, 23), 'wrong primary critical');
  const expectedEndpoints = new Set<string>();
  for (const variant of VARIANTS) for (const workload of WORKLOADS) for (const lane of LANES) for (const metric of METRICS) expectedEndpoints.add(`${variant}/${workload}/${lane}/${metric}`);
  const primarySeen = new Set<string>(), expectedAA = new Map<string, number>();
  for (const p of assessment.primary) {
    object(p, 'primary endpoint');
    exactKeys(p, ['variant', 'endpoint', 'metric', 'stratumDifferences', 'meanDifference',
      'sampleVariance', 'standardError', 'upperBound', 'status', 'reason', 'descriptive',
      'maxCenteredSquaredShare'], 'primary endpoint');
    demand(typeof p.reason === 'string', 'primary reason unavailable');
    object(p.descriptive, 'primary descriptive summaries'); exactKeys(p.descriptive, ['A1', 'A2', 'B'], 'primary descriptive summaries');
    demand(expectedEndpoints.has(p.endpoint) && !primarySeen.has(p.endpoint), 'unknown/duplicate primary endpoint'); primarySeen.add(p.endpoint);
    const [variant, workload, lane, metric] = p.endpoint.split('/') as [Variant, Slot['workload'], Slot['lane'], Metric];
    demand(p.variant === variant && p.metric === metric, 'primary endpoint identity mismatch');
    const rows = records.get(variant)!, ds: number[] = [], aaGroups: number[] = [];
    for (let h = 0; h < 24; h++) { const differences: number[] = [], groups = [0, 0, 0];
      for (let b = 0; b < 6; b++) { const y: Partial<Record<Role, number>> = {}; let bPosition = -1;
        for (let pos = 0; pos < 3; pos++) { const row = rows.get(`${workload}/${lane}/${h}/${b}/${pos}`)!; y[row.role] = cost(row, metric); if (row.role === 'B') bPosition = pos; }
        groups[bPosition]! += y.A2! - y.A1!;
        differences.push(y.B! - (y.A1! + y.A2!) / 2); }
      ds.push(mean(differences)); aaGroups.push(...groups); }
    expectedAA.set(p.endpoint, aaGroups.reduce((a, b) => a + b, 0) / 144);
    const estimate = mean(ds), ss = ds.map(x => (x - estimate) ** 2), sum = ss.reduce((a, b) => a + b, 0);
    const variance = new Set(ds).size === 1 ? 0 : sum / 23;
    const upper = variance > 0 ? estimate + assessment.tCritical * Math.sqrt(variance / 24) : null;
    const share = variance > 0 ? Math.max(...ss) / sum : null;
    demand(isDeepStrictEqual(p.stratumDifferences, ds) && p.meanDifference === estimate && p.sampleVariance === variance && p.standardError === Math.sqrt(variance / 24) && p.upperBound === upper && p.maxCenteredSquaredShare === share, 'primary statistics do not match retained rows');
    demand(p.status === (upper !== null && upper <= 0 ? 'SUPPORTED_APPROXIMATELY' : 'HOLD'), 'primary status mismatch');
  }
  const aaSeen = new Set<string>();
  for (const a of assessment.aa) { object(a, 'AA endpoint'); exactKeys(a, ['variant', 'endpoint', 'observedDifference', 'pValue', 'holmRejected', 'draws'], 'AA endpoint');
    demand(expectedEndpoints.has(a.endpoint) && !aaSeen.has(a.endpoint), 'unknown/duplicate AA endpoint'); aaSeen.add(a.endpoint);
    demand(a.endpoint.startsWith(`${a.variant}/`) && a.observedDifference === expectedAA.get(a.endpoint) && a.draws === 99999 && Number.isFinite(a.pValue) && a.pValue >= .00001 && a.pValue <= 1 && typeof a.holmRejected === 'boolean', 'invalid AA diagnostic'); }
  const rejected = api.holmReject(assessment.aa.map(a => a.pValue), .05);
  demand(assessment.aa.every((a, i) => a.holmRejected === rejected[i]), 'global AA Holm16 mismatch');
  return { family, assessment, records };
}

/** No new primary inference or Monte Carlo rerun. Reconciles the frozen result,
 * then adds only the registered dominance and previous-ROLE HOLD diagnostics. */
export function assessProtocolGuards(input: unknown, api: FrozenAPI): GuardResult {
  const raw = input !== null && typeof input === 'object' ? input as Record<string, unknown> : {};
  const result: GuardResult = { schema: GUARD_POLICY.schema, policy: GUARD_POLICY,
    overallStatus: 'HOLD', inputValid: false, underlyingStatus: (raw.primaryAssessment as Partial<Assessment> | undefined)?.status,
    reasons: [], dominance: [], carryover: [], retainedCohorts: raw.cohorts,
    diagnosticFamilies: { aa: 'frozen analyzer: Holm16 at alpha0.05', carryover: 'separate approximate two-sided Bonferroni16 at alpha0.05', combined: 'combined diagnostic false-alarm probability is not claimed to be5%' },
    limitations: LIMITATIONS };
  try {
    const { assessment, records } = validated(input, api); result.inputValid = true;
    if (assessment.status === 'HOLD') result.reasons.push('Underlying primary assessment is HOLD.');
    if (assessment.primary.some(p => p.status === 'HOLD') || assessment.aa.some(a => a.holmRejected)) result.reasons.push('Underlying primary/AA family has a HOLD.');
    const critical = api.tCritical(GUARD_POLICY.carryoverTail, 23);
    for (const p of assessment.primary) {
      const dominant = dominanceDecision(p.maxCenteredSquaredShare);
      result.dominance.push({ endpoint: p.endpoint, share: p.maxCenteredSquaredShare, threshold: 1 / 4, strictGreaterThan: true,
        stratumDifferences: [...p.stratumDifferences], flag: dominant ? 'HOLD' : 'NO_OBSERVED_DOMINANCE',
        reason: p.maxCenteredSquaredShare === null ? 'Primary variance/dominance unavailable.' : dominant ? 'Observed centered squared share is greater than1/4.' : 'Observed centered squared share does not exceed1/4; unseen tails remain unverified.' });
      if (dominant) result.reasons.push(`Dominance HOLD: ${p.endpoint}`);
      const [variant, workload, lane, metric] = p.endpoint.split('/') as [Variant, Slot['workload'], Slot['lane'], Metric];
      const rows = records.get(variant)!, strata: StratumContext[] = [];
      for (let h = 0; h < 24; h++) {
        const contributors: Contributor[] = [];
        for (let b = 0; b < 6; b++) for (let pos = 1; pos < 3; pos++) {
          const row = rows.get(`${workload}/${lane}/${h}/${b}/${pos}`)!, previous = rows.get(`${workload}/${lane}/${h}/${b}/${pos - 1}`)!;
          if (row.role === 'B') continue;
          contributors.push({ variant, workload, lane, metric, stratum: h, block: b, position: pos, role: row.role,
            previousRole: previous.role, context: previous.role === 'B' ? 'A-after-B-role' : 'A-after-A-role', cost: cost(row, metric),
            observationKey: key(row), evidenceSha256: row.evidenceSha256, previousObservationKey: key(previous), previousEvidenceSha256: previous.evidenceSha256 });
        }
        const afterB = contributors.filter(c => c.context === 'A-after-B-role'), afterA = contributors.filter(c => c.context === 'A-after-A-role');
        for (const group of [afterB, afterA]) { demand(group.length === 4, 'context must contain exactly four A roles');
          for (const role of ['A1', 'A2']) demand(group.filter(c => c.role === role).length === 2, 'unbalanced context A labels');
          for (const pos of [1, 2]) demand(group.filter(c => c.position === pos).length === 2, 'unbalanced context positions'); }
        const meanAfterB = mean(afterB.map(c => c.cost)), meanAfterA = mean(afterA.map(c => c.cost));
        strata.push({ stratum: h, meanAfterB, meanAfterA, difference: meanAfterB - meanAfterA, contributors });
      }
      const cs = strata.map(s => s.difference), estimate = mean(cs), constant = new Set(cs).size === 1;
      const variance = constant ? 0 : cs.reduce((a, x) => a + (x - estimate) ** 2, 0) / 23, se = Math.sqrt(variance / 24);
      demand(Number.isFinite(estimate) && Number.isFinite(variance), 'carryover statistic unavailable');
      const usable = variance > 0 && se > 0 && Number.isFinite(estimate / se);
      const lower = usable ? estimate - critical * se : null, upper = usable ? estimate + critical * se : null;
      const hold = constant ? cs[0] !== 0 : !usable || lower! > 0 || upper! < 0;
      const diagnostic: CarryoverDiagnostic = { endpoint: p.endpoint, strata, meanDifference: estimate, sampleVariance: variance, standardError: se,
        tStatistic: usable ? estimate / se : null, critical, lowerBound: lower, upperBound: upper,
        flag: hold ? 'HOLD' : 'NO_OBSERVED_EVIDENCE', reason: constant
          ? (hold ? 'Constant nonzero previous-role contrast; HOLD without an equivalence interval.' : 'Constant zero: no observed evidence; confidence/equivalence interval unavailable.')
          : (!usable ? 'Nonconstant context variance/statistic unavailable; HOLD without an interval.' : hold ? 'Approximate Bonferroni16 context interval strictly excludes zero.' : 'Approximate context interval includes zero; no proof of no carryover.') };
      result.carryover.push(diagnostic); if (hold) result.reasons.push(`Previous-role HOLD: ${p.endpoint}`);
    }
    demand(result.dominance.length === 16 && result.carryover.length === 16, 'incomplete guard family');
    if (result.reasons.length === 0) result.overallStatus = 'SUPPORTED_APPROXIMATELY';
  } catch (error) {
    result.overallStatus = 'HOLD'; result.inputValid = false;
    result.reasons.push(`Input/derivation unavailable: ${error instanceof Error ? error.message : String(error)}. Rejected raw cohorts retained; no missing diagnostic values invented.`);
  }
  return result;
}
