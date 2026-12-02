import assert from 'node:assert/strict';
import test from 'node:test';
import * as api from './statistics.ts';
import type { Assessment, Cohort, Custody, Descriptive, Metric, Observation, PrimaryResult,
  Role, Slot, Variant } from './statistics.ts';
import { ANALYSIS_SHA256, GUARD_POLICY, assessProtocolGuards, dominanceDecision } from './protocol-guards.ts';
import type { GuardInput } from './protocol-guards.ts';

const variants = ['F4', 'F5'] as const, workloads = ['c2', 'optional-observer'] as const,
  lanes = ['1t', 'max'] as const, metrics = ['latencyMs', 'peakRssBytes'] as const;
const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const rowKey = (s: Slot) => `${s.workload}/${s.lane}/${s.stratum}/${s.block}/${s.position}`;
const rowCost = (o: Observation, metric: Metric) => metric === 'latencyMs' ? mean(o.latencyDurationsMs) : o.peakRssBytes;
function describe(xs: number[]): Descriptive { const sorted = [...xs].sort((a, b) => a - b);
  const q = (p: number) => sorted[Math.ceil(p * xs.length) - 1]!;
  return { mean: mean(xs), p50: q(.5), p95: q(.95), p99: q(.99), max: q(1), n: xs.length }; }

type Mode = 'clean' | 'latent' | 'constant-carryover' | 'neutral-varying' | 'dominant' | 'flat-primary';
/** Synthetic fixture only: literal identifiers, no OS seed source or MC call. */
function fixture(mode: Mode = 'clean'): GuardInput {
  const registration = api.createGlobalRegistration({ analysisModuleSha256: ANALYSIS_SHA256,
    freezeManifestSha256: '01'.repeat(32), variants: variants.map((variant, i) => ({ variant,
      scheduleSeed: (i ? '13' : '11').repeat(32), analysisSeed: (i ? '14' : '12').repeat(32),
      binding: { baselineSourceSha: '1'.repeat(40), candidateSourceSha: (i ? '3' : '2').repeat(40),
        driverSourceSha: '4'.repeat(40), baselineExecutableSha256: '05'.repeat(32),
        candidateExecutableSha256: (i ? '07' : '06').repeat(32) } })) });
  const plans = variants.map(variant => api.createVariantPlan(registration, variant, {
    hostManifestSha256: '08'.repeat(32), cells: workloads.flatMap(workload => lanes.map(lane => ({ workload, lane, repetitions: 2, expectedExitCode: 1 }))),
  }));
  const family = api.createFamilyPlan(registration, plans), globalHash = api.sha256(api.globalRegistrationBytes(registration));
  const cohorts: Cohort[] = plans.map(plan => {
    const slots = new Map(plan.slots.map(s => [rowKey(s), s]));
    const observations = plan.slots.map(slot => {
      const previous = slot.position > 0 ? slots.get(`${slot.workload}/${slot.lane}/${slot.stratum}/${slot.block}/${slot.position - 1}`) : undefined;
      const targeted = plan.variant === 'F4' && slot.workload === 'c2' && slot.lane === '1t';
      let delta = 0;
      if (targeted && previous?.role === 'B' && slot.role !== 'B') {
        if (mode === 'latent') delta = 5 + slot.stratum % 4;
        if (mode === 'constant-carryover') delta = 3;
        if (mode === 'neutral-varying') delta = slot.stratum % 2 ? 2 : -2;
      }
      let effect = mode === 'flat-primary' ? -20 : -(20 + slot.stratum % 4);
      if (targeted && mode === 'dominant' && slot.stratum === 23) effect = -1;
      const latency = 100 + (slot.role === 'B' ? effect : delta);
      const rss = (100 + (slot.role === 'B' ? effect : 0)) * 10000;
      return { ...slot, latencyDurationsMs: [latency, latency], latencyExitCodes: [1, 1],
        peakRssBytes: rss, rssExitCode: 1, complete: true, evidenceSha256: '09'.repeat(32) };
    });
    const custody: Custody = { globalRegistrationSha256: globalHash, variantPlanSha256: api.sha256(api.variantPlanBytes(plan)),
      globalRegistrationArchivedBeforeEitherB: true, sourceDriverAndArtifactsVerified: true,
      completeRawEvidence: true, completeCorrectness: true, allFilesUnchanged: true,
      executableHashesVerifiedBeforeAndAfter: true, sourceProfileWorkloadsAffinityAndRootsVerified: true,
      noCompilationInsideMeasurement: true, scheduleArchivedBeforeB: true,
      noCarryoverAssumptionAccepted: true, cltAndNoDominantStratumAssumptionsAccepted: true };
    return { variant: plan.variant, observations, custody };
  });
  const critical = api.tCritical(.05 / 16, 23), primary: PrimaryResult[] = [], aa: Assessment['aa'] = [],
    descriptiveRows: Assessment['descriptiveRows'] = [], hashes = {} as Record<Variant, string>;
  // Construct the known synthetic analyzer receipt analytically. No analyzeFamily
  // call: all conditional AA group contributions are exactly zero in these data.
  for (const variant of variants) {
    const plan = plans.find(p => p.variant === variant)!, cohort = cohorts.find(c => c.variant === variant)!,
      rows = new Map(cohort.observations.map(o => [rowKey(o), o]));
    hashes[variant] = api.sha256(api.variantPlanBytes(plan));
    for (const slot of plan.slots) { const row = rows.get(rowKey(slot))!; descriptiveRows.push({ ...structuredClone(row), variant, latencyMeanMs: mean(row.latencyDurationsMs) }); }
    for (const workload of workloads) for (const lane of lanes) for (const metric of metrics) {
      const ds: number[] = [], values: Record<Role, number[]> = { A1: [], A2: [], B: [] };
      for (let h = 0; h < 24; h++) { const diffs: number[] = [];
        for (let b = 0; b < 6; b++) { const y: Partial<Record<Role, number>> = {};
          for (let p = 0; p < 3; p++) { const row = rows.get(`${workload}/${lane}/${h}/${b}/${p}`)!;
            y[row.role] = rowCost(row, metric); values[row.role].push(...(metric === 'latencyMs' ? row.latencyDurationsMs : [row.peakRssBytes])); }
          diffs.push(y.B! - (y.A1! + y.A2!) / 2); }
        ds.push(mean(diffs)); }
      const estimate = mean(ds), squares = ds.map(d => (d - estimate) ** 2), sum = squares.reduce((a, b) => a + b, 0),
        variance = new Set(ds).size === 1 ? 0 : sum / 23, se = Math.sqrt(variance / 24), upper = variance > 0 ? estimate + critical * se : null;
      const endpoint = `${variant}/${workload}/${lane}/${metric}`;
      primary.push({ variant, endpoint, metric, stratumDifferences: ds, meanDifference: estimate,
        sampleVariance: variance, standardError: se, upperBound: upper,
        status: upper !== null && upper <= 0 ? 'SUPPORTED_APPROXIMATELY' : 'HOLD', reason: 'synthetic analytic fixture',
        descriptive: { A1: describe(values.A1), A2: describe(values.A2), B: describe(values.B) },
        maxCenteredSquaredShare: variance > 0 ? Math.max(...squares) / sum : null });
      aa.push({ variant, endpoint, observedDifference: 0, pValue: 1, holmRejected: false, draws: 99999 });
    }
  }
  const primaryAssessment: Assessment = { schema: api.POLICY.schema, policy: api.POLICY, tCritical: critical,
    status: primary.every(p => p.status === 'SUPPORTED_APPROXIMATELY') ? 'SUPPORTED_APPROXIMATELY' : 'HOLD',
    primary, aa, descriptiveRows, globalRegistrationSha256: globalHash, variantPlanSha256: hashes, limitations: api.LIMITATIONS };
  return { family, cohorts, primaryAssessment };
}

function independentCritical(tail: number): number {
  const survival = (t: number) => { const theta = Math.atan(t / Math.sqrt(23)); let integral = Math.PI / 2 - theta, norm = Math.PI / 2;
    for (let n = 2; n <= 22; n += 2) { integral = (n - 1) / n * integral - Math.sin(theta) * Math.cos(theta) ** (n - 1) / n; norm *= (n - 1) / n; }
    return integral / (2 * norm); };
  let low = 0, high = 8;
  for (let i = 0; i < 100; i++) { const mid = (low + high) / 2; if (survival(mid) > tail) low = mid; else high = mid; }
  return high;
}

test('carryover critical independently matches cos22 reduction; dominance uses strict >1/4', () => {
  assert.ok(Math.abs(api.tCritical(.05 / 32, 23) - independentCritical(.05 / 32)) < 5e-12);
  assert.equal(GUARD_POLICY.carryoverTail, .05 / 32);
  assert.equal(dominanceDecision(.25), false); assert.equal(dominanceDecision(.25000000000000006), true);
  assert.equal(dominanceDecision(null), true); assert.equal(dominanceDecision(NaN), true);
});

test('clean zero contexts retain all3072 contributors without inventing equivalence intervals', () => {
  const input = fixture(), before = structuredClone(input), result = assessProtocolGuards(input, api);
  assert.equal(result.overallStatus, 'SUPPORTED_APPROXIMATELY'); assert.equal(result.inputValid, true);
  assert.equal(result.dominance.length, 16); assert.equal(result.carryover.length, 16);
  assert.equal(result.carryover.flatMap(c => c.strata.flatMap(s => s.contributors)).length, 16 * 24 * 8);
  assert.ok(result.carryover.every(c => c.flag === 'NO_OBSERVED_EVIDENCE' && c.lowerBound === null && c.upperBound === null && c.tStatistic === null));
  for (const c of result.carryover) for (const s of c.strata) {
    assert.equal(s.difference, 0); assert.equal(s.contributors.length, 8);
    assert.equal(s.contributors.filter(r => r.context === 'A-after-B-role').length, 4);
    assert.equal(s.contributors.filter(r => r.context === 'A-after-A-role').length, 4);
    assert.ok(s.contributors.every(r => r.position > 0 && r.previousEvidenceSha256.length === 64));
  }
  assert.deepEqual(input, before); assert.deepEqual(result.retainedCohorts, input.cohorts);
  assert.ok(result.limitations.some(x => x.includes('combined false-alarm')));
});

test('latent A-label-balanced previous-B cost is invisible to AA yet triggers context HOLD', () => {
  const input = fixture('latent'), cohort = input.cohorts.find(c => c.variant === 'F4')!;
  // Prove all legal conditional AA sign-group contributions are zero; hence
  // p=1 for any99999 draws without performing RNG/MC or invoking the analyzer.
  const rows = new Map(cohort.observations.map(o => [rowKey(o), o]));
  for (let h = 0; h < 24; h++) { const group = [0, 0, 0];
    for (let b = 0; b < 6; b++) { const ys: Partial<Record<Role, number>> = {}; let bPos = -1;
      for (let p = 0; p < 3; p++) { const row = rows.get(`c2/1t/${h}/${b}/${p}`)!; ys[row.role] = rowCost(row, 'latencyMs'); if (row.role === 'B') bPos = p; }
      group[bPos]! += ys.A2! - ys.A1!; }
    assert.deepEqual(group, [0, 0, 0]); }
  assert.ok(input.primaryAssessment.aa.every(a => a.pValue === 1));
  const result = assessProtocolGuards(input, api), target = result.carryover.find(c => c.endpoint === 'F4/c2/1t/latencyMs')!;
  assert.equal(result.inputValid, true); assert.equal(result.overallStatus, 'HOLD');
  assert.equal(target.flag, 'HOLD'); assert.ok(target.lowerBound! > 0); assert.ok(target.sampleVariance > 0);
  assert.equal(target.strata[0]!.difference, 5); assert.equal(target.strata[3]!.difference, 8);
});

test('constant nonzero context holds without a point interval; varying neutral context stays descriptive', () => {
  const nonzero = assessProtocolGuards(fixture('constant-carryover'), api), target = nonzero.carryover.find(c => c.endpoint === 'F4/c2/1t/latencyMs')!;
  assert.equal(nonzero.overallStatus, 'HOLD'); assert.equal(target.flag, 'HOLD'); assert.equal(target.meanDifference, 3);
  assert.equal(target.lowerBound, null); assert.equal(target.upperBound, null); assert.equal(target.tStatistic, null);
  const neutral = assessProtocolGuards(fixture('neutral-varying'), api), n = neutral.carryover.find(c => c.endpoint === target.endpoint)!;
  assert.equal(neutral.overallStatus, 'SUPPORTED_APPROXIMATELY'); assert.equal(n.meanDifference, 0); assert.ok(n.sampleVariance > 0);
  assert.ok(n.lowerBound! < 0 && n.upperBound! > 0); assert.equal(n.flag, 'NO_OBSERVED_EVIDENCE');
});

test('observed dominant stratum holds even while all candidate upper bounds are strongly negative', () => {
  const input = fixture('dominant'); assert.equal(input.primaryAssessment.status, 'SUPPORTED_APPROXIMATELY');
  const result = assessProtocolGuards(input, api), target = result.dominance.find(c => c.endpoint === 'F4/c2/1t/latencyMs')!;
  assert.equal(result.inputValid, true); assert.equal(result.overallStatus, 'HOLD'); assert.equal(target.flag, 'HOLD'); assert.ok(target.share! > .25);
  assert.ok(input.primaryAssessment.primary.find(p => p.endpoint === target.endpoint)!.upperBound! < -10);
  assert.ok(result.carryover.every(c => c.flag === 'NO_OBSERVED_EVIDENCE'));
});

test('underlying root HOLD can never be overridden by otherwise clear guard diagnostics', () => {
  const input = fixture(); input.primaryAssessment.status = 'HOLD';
  const result = assessProtocolGuards(input, api); assert.equal(result.inputValid, true); assert.equal(result.overallStatus, 'HOLD');
  assert.ok(result.reasons.some(r => r.includes('Underlying primary assessment')));
  const flat = assessProtocolGuards(fixture('flat-primary'), api); assert.equal(flat.overallStatus, 'HOLD'); assert.ok(flat.dominance.every(d => d.share === null && d.flag === 'HOLD'));
});

test('sparse/wrong-position/role/count/source/custody/unknown faults return HOLD and preserve rejected raw input', () => {
  const faults: [string, (input: GuardInput) => void][] = [
    ['missing-job', x => { x.cohorts = x.cohorts.slice(1); }],
    ['duplicate-job', x => { x.cohorts = [x.cohorts[0]!, x.cohorts[0]!]; }],
    ['sparse-row', x => { delete (x.cohorts[0]!.observations as Observation[])[0]; }],
    ['sparse-duration', x => { delete (x.cohorts[0]!.observations[0]!.latencyDurationsMs as number[])[0]; }],
    ['wrong-position', x => { x.cohorts[0]!.observations[0]!.position = 3; }],
    ['wrong-role', x => { (x.cohorts[0]!.observations[0] as unknown as { role: string }).role = 'unknown'; }],
    ['wrong-count', x => { (x.cohorts[0]!.observations as Observation[]).pop(); }],
    ['duplicate-slot', x => { (x.cohorts[0]!.observations as Observation[])[1] = x.cohorts[0]!.observations[0]!; }],
    ['missing-custody', x => { x.cohorts[0]!.custody.completeCorrectness = false; }],
    ['wrong-source-module', x => { x.family.registration.analysisModuleSha256 = 'ff'.repeat(32); }],
    ['wrong-plan-hash', x => { x.primaryAssessment.variantPlanSha256.F4 = 'ff'.repeat(32); }],
    ['wrong-retained-rows', x => { x.primaryAssessment.descriptiveRows.pop(); }],
    ['unknown-endpoint', x => { x.primaryAssessment.primary[0]!.endpoint = 'F6/c2/1t/latencyMs'; }],
    ['wrong-primary-statistic', x => { x.primaryAssessment.primary[0]!.meanDifference -= 100; }],
    ['unknown-status', x => { (x.primaryAssessment as unknown as { status: string }).status = 'PASS'; }],
    ['unknown-assessment-field', x => { (x.primaryAssessment as unknown as Record<string, unknown>).qualified = true; }],
    ['missing-AA-statistic', x => { delete (x.primaryAssessment.aa[0] as unknown as Record<string, unknown>).observedDifference; }],
  ];
  for (const [name, fault] of faults) { const input = fixture(); fault(input); const result = assessProtocolGuards(input, api);
    assert.equal(result.overallStatus, 'HOLD', name); assert.equal(result.inputValid, false, name);
    assert.deepEqual(result.retainedCohorts, input.cohorts, name); assert.ok(result.reasons.length > 0, name); }
  assert.equal(assessProtocolGuards(null, api).overallStatus, 'HOLD');
});
