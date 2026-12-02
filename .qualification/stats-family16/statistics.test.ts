import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { POLICY, WORKLOADS, LANES, VARIANTS, PERMUTATIONS, ValidationError,
  analyzeFamily, archiveFamilyPlan, archiveGlobalRegistration, archiveVariantPlan,
  createFamilyPlan, createGlobalRegistration, createVariantPlan,
  globalRegistrationBytes, holmReject, sha256, tCritical, tSurvivalPositive,
  uniformIntFrom, validateFamilyPlan, variantPlanBytes } from './statistics.ts';
import type { Cohort, Custody, FamilyPlan, GlobalRegistration, Observation, VariantPlan } from './statistics.ts';

/** All identifiers/seeds below are synthetic fixtures, never campaign lotteries. */
function registration(): GlobalRegistration {
  return createGlobalRegistration({ freezeManifestSha256: '07'.repeat(32), analysisModuleSha256: '08'.repeat(32),
    variants: VARIANTS.map((variant, i) => ({ variant, scheduleSeed: (i ? '13' : '11').repeat(32),
      analysisSeed: (i ? '14' : '12').repeat(32), binding: {
        baselineSourceSha: '609a688ae09c01a52a3c2ffa22c2acef742691d1',
        candidateSourceSha: (i ? '3' : '2').repeat(40), driverSourceSha: '4'.repeat(40),
        baselineExecutableSha256: '05'.repeat(32), candidateExecutableSha256: (i ? '16' : '06').repeat(32),
      } })) });
}
function familyFixture(): FamilyPlan {
  const global = registration();
  return createFamilyPlan(global, VARIANTS.map((variant, i) => createVariantPlan(global, variant, {
    hostManifestSha256: (i ? '10' : '09').repeat(32),
    cells: WORKLOADS.flatMap(workload => LANES.map(lane => ({ workload, lane,
      repetitions: i ? 3 : 2, expectedExitCode: workload === 'c2' ? 0 : 1 }))),
  })));
}
function custody(plan: VariantPlan): Custody {
  return { globalRegistrationSha256: plan.globalRegistrationSha256, variantPlanSha256: sha256(variantPlanBytes(plan)),
    globalRegistrationArchivedBeforeEitherB: true, sourceDriverAndArtifactsVerified: true,
    completeRawEvidence: true, completeCorrectness: true, allFilesUnchanged: true,
    executableHashesVerifiedBeforeAndAfter: true, sourceProfileWorkloadsAffinityAndRootsVerified: true,
    noCompilationInsideMeasurement: true, scheduleArchivedBeforeB: true,
    noCarryoverAssumptionAccepted: true, cltAndNoDominantStratumAssumptionsAccepted: true };
}
function observations(plan: VariantPlan, mode: 'improve' | 'regress' | 'degenerate', aaArtifact = false): Observation[] {
  return plan.slots.map(slot => {
    const magnitude = mode === 'degenerate' ? 10.1 : 10 + slot.stratum % 5;
    const effect = mode === 'regress' ? magnitude : -magnitude;
    const artifact = aaArtifact && slot.role === 'A2' && slot.workload === 'c2' && slot.lane === '1t' ? 2 : 0;
    const cost = 100 + (slot.role === 'B' ? effect : artifact);
    const cell = plan.cells.find(c => c.workload === slot.workload && c.lane === slot.lane)!;
    return { ...slot, latencyDurationsMs: Array.from({ length: cell.repetitions }, () => cost),
      latencyExitCodes: Array.from({ length: cell.repetitions }, () => cell.expectedExitCode),
      peakRssBytes: Math.round(cost * 10000), rssExitCode: cell.expectedExitCode,
      complete: true, evidenceSha256: '19'.repeat(32) };
  });
}
function cohorts(family: FamilyPlan, modes: readonly ['improve' | 'regress' | 'degenerate', 'improve' | 'regress' | 'degenerate'] = ['improve', 'improve']): Cohort[] {
  return family.variants.map((p, i) => ({ variant: p.variant, observations: observations(p, modes[i]!), custody: custody(p) }));
}

test('both seeded plans are reproducible and all144 blocks per cell preserve legal balance', () => {
  const family = familyFixture(); assert.deepEqual(family, familyFixture());
  assert.equal(family.variants.length, 2); assert.equal(POLICY.primaryEndpoints, 16); assert.equal(POLICY.aaEndpoints, 16);
  assert.ok(Object.isFrozen(POLICY)); assert.equal(POLICY.margin, 0); assert.equal(POLICY.aaDraws, 99999);
  for (const plan of family.variants) {
    assert.equal(plan.slots.length, 1728);
    for (const workload of WORKLOADS) for (const lane of LANES) for (let h = 0; h < 24; h++) {
      const slots = plan.slots.filter(s => s.workload === workload && s.lane === lane && s.stratum === h);
      const orders = Array.from({ length: 6 }, (_, b) => slots.filter(s => s.block === b).map(s => s.role).join(','));
      assert.deepEqual(orders.sort(), PERMUTATIONS.map(p => p.join(',')).sort());
    }
  }
  assert.notDeepEqual(family.variants[0]!.slots, family.variants[1]!.slots);
});

test('global source/driver/base bytes and all four independent seed identities are guarded', () => {
  const good = registration();
  const cases = [
    (r: GlobalRegistration) => { r.variants[1]!.analysisSeed = r.variants[0]!.scheduleSeed; },
    (r: GlobalRegistration) => { r.variants[1]!.binding.baselineSourceSha = 'f'.repeat(40); },
    (r: GlobalRegistration) => { r.variants[1]!.binding.baselineExecutableSha256 = 'ff'.repeat(32); },
    (r: GlobalRegistration) => { r.variants[1]!.binding.driverSourceSha = 'f'.repeat(40); },
    (r: GlobalRegistration) => { r.variants[1]!.binding.candidateSourceSha = r.variants[0]!.binding.candidateSourceSha; },
  ];
  for (const change of cases) { const bad = structuredClone(good); change(bad); assert.throws(() => createGlobalRegistration(bad), ValidationError); }
  assert.throws(() => createGlobalRegistration({ ...good, variants: good.variants.slice(1) }), /both registered/);
});

test('finalized variant cannot replace registered seeds, source/driver/bytes, module or manifest', () => {
  const family = familyFixture();
  const changes = [
    (p: VariantPlan) => { p.analysisSeed = '44'.repeat(32); },
    (p: VariantPlan) => { p.binding.candidateSourceSha = 'f'.repeat(40); },
    (p: VariantPlan) => { p.binding.driverSourceSha = 'e'.repeat(40); },
    (p: VariantPlan) => { p.binding.candidateExecutableSha256 = 'ff'.repeat(32); },
    (p: VariantPlan) => { p.freezeManifestSha256 = 'ee'.repeat(32); },
    (p: VariantPlan) => { p.analysisModuleSha256 = 'ee'.repeat(32); },
  ];
  for (const change of changes) {
    const bad = structuredClone(family); change(bad.variants[0]!);
    assert.throws(() => validateFamilyPlan(bad), /globally registered/);
  }
  assert.throws(() => createFamilyPlan(family.registration, family.variants.slice(1)), /both complete/);
  assert.throws(() => createFamilyPlan(family.registration, [family.variants[0]!, family.variants[0]!]), /duplicate/);
});

test('exclusive archives distinguish global pre-either-B, variant pre-own-B and later reconciliation', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'triplet-family16-SYNTHETIC-'));
  try {
    const family = familyFixture(), globalPath = join(dir, 'global.json'), variantPath = join(dir, 'F4.json');
    await assert.rejects(archiveGlobalRegistration(globalPath, family.registration, false), /before either B/);
    const globalHash = await archiveGlobalRegistration(globalPath, family.registration, true);
    assert.equal(globalHash, sha256(await readFile(globalPath, 'utf8')));
    assert.equal(globalHash, family.variants[0]!.globalRegistrationSha256);
    await assert.rejects(archiveGlobalRegistration(globalPath, family.registration, true), /EEXIST/);
    await assert.rejects(archiveVariantPlan(variantPath, family.variants[0]!, false), /before own B/);
    assert.equal(await archiveVariantPlan(variantPath, family.variants[0]!, true), sha256(variantPlanBytes(family.variants[0]!)));
    assert.equal((await stat(variantPath)).mode & 0o222, 0);
    await assert.rejects(archiveVariantPlan(variantPath, family.variants[0]!, true), /EEXIST/);
    const familyPath = join(dir, 'later-reconciliation.json');
    assert.equal(await archiveFamilyPlan(familyPath, family), sha256(await readFile(familyPath, 'utf8')));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('unbiased integer draws reject the high-word modulo tail', () => {
  const words = [0xffff_ffff, 0xffff_fffe, 7]; let calls = 0;
  assert.equal(uniformIntFrom(6, () => words[calls++]!), 1); assert.equal(calls, 3);
});

test('family16 t critical matches an independent cos22 integral and analytical quantiles', () => {
  const reference = 3.0094539285447355;
  assert.ok(Math.abs(tCritical(.05 / 16, 23) - reference) < 4e-12);
  assert.ok(Math.abs(tSurvivalPositive(reference, 23) - .003125) < 1e-14);
  assert.ok(tCritical(.05 / 16, 23) > tCritical(.05 / 8, 23));
  assert.ok(Math.abs(tCritical(.025, 1) - 1 / Math.tan(Math.PI * .025)) < 2e-11);
  const q = .9; assert.ok(Math.abs(tCritical(.05, 2) - Math.sqrt(2) * q / Math.sqrt(1 - q * q)) < 1e-12);
});

test('missing job/cell, duplicate slot/cohort, incomplete statuses/custody and source drift reject the family', () => {
  const family = familyFixture(), complete = cohorts(family);
  assert.throws(() => analyzeFamily(family, complete.slice(1)), /both jobs/);
  assert.throws(() => analyzeFamily(family, [complete[0]!, complete[0]!]), /duplicate cohort/);
  const change = (patch: Partial<Cohort>): Cohort[] => [complete[0]!, { ...complete[1]!, ...patch }];
  assert.throws(() => analyzeFamily(family, change({ observations: complete[1]!.observations.filter(o => o.lane !== 'max') })), /missing or extra/);
  const duplicate = [...complete[1]!.observations]; duplicate[1] = duplicate[0]!;
  assert.throws(() => analyzeFamily(family, change({ observations: duplicate })), /duplicate observation/);
  const patchFirst = (patch: Partial<Observation>): Cohort[] => change({ observations: [{ ...complete[1]!.observations[0]!, ...patch }, ...complete[1]!.observations.slice(1)] });
  assert.throws(() => analyzeFamily(family, patchFirst({ complete: false })), /incomplete evidence/);
  assert.throws(() => analyzeFamily(family, patchFirst({ latencyDurationsMs: new Array<number>(3) })), /invalid duration/);
  assert.throws(() => analyzeFamily(family, patchFirst({ latencyExitCodes: new Array<number>(3) })), /unexpected exit/);
  assert.throws(() => analyzeFamily(family, patchFirst({ rssExitCode: 137 })), /unexpected exit/);
  assert.throws(() => analyzeFamily(family, patchFirst({ peakRssBytes: NaN })), /invalid RSS/);
  for (const field of ['completeCorrectness', 'completeRawEvidence', 'globalRegistrationArchivedBeforeEitherB', 'sourceDriverAndArtifactsVerified'] as const) {
    assert.throws(() => analyzeFamily(family, change({ custody: { ...complete[1]!.custody, [field]: false } })), /custody\/assumption/);
  }
  assert.throws(() => analyzeFamily(family, change({ custody: {} as Custody })), /registration hash/);
  assert.throws(() => analyzeFamily(family, change({ custody: { ...complete[1]!.custody, globalRegistrationSha256: 'ff'.repeat(32) } })), /registration hash/);
  assert.throws(() => analyzeFamily(family, change({ custody: { ...complete[1]!.custody, variantPlanSha256: 'ff'.repeat(32) } })), /variant plan hash/);
  const drift = structuredClone(family); drift.variants[0]!.binding.driverSourceSha = 'a'.repeat(40);
  assert.throws(() => analyzeFamily(drift, complete), /globally registered/);
});

test('Holm16 is one global family, not two permissive eight-test corrections', () => {
  const globalP = [.004, ...Array.from({ length: 15 }, () => 1)];
  assert.ok(holmReject(globalP, .05).every(x => !x));
  assert.equal(holmReject(globalP.slice(0, 8), .05)[0], true);
  assert.throws(() => holmReject([0], .05), ValidationError);
});

test('complete synthetic improvement uses16 bounds/16 diagnostics and retains every raw descriptive row', () => {
  const family = familyFixture(), complete = cohorts(family), result = analyzeFamily(family, complete);
  assert.equal(result.status, 'SUPPORTED_APPROXIMATELY'); assert.equal(result.primary.length, 16); assert.equal(result.aa.length, 16);
  assert.equal(result.descriptiveRows.length, 3456);
  assert.equal(result.globalRegistrationSha256, sha256(globalRegistrationBytes(family.registration)));
  assert.ok(result.aa.every(a => a.pValue === 1 && !a.holmRejected && a.draws === 99999));
  for (const r of result.primary) {
    assert.ok(r.endpoint.startsWith(`${r.variant}/`)); assert.equal(r.stratumDifferences.length, 24);
    assert.ok(r.upperBound! < 0); assert.ok(r.sampleVariance > 0);
    const manualMean = r.stratumDifferences.reduce((a, b) => a + b, 0) / 24;
    const manualVariance = r.stratumDifferences.reduce((a, x) => a + (x - manualMean) ** 2, 0) / 23;
    assert.equal(r.upperBound, manualMean + result.tCritical * Math.sqrt(manualVariance / 24));
    assert.equal(r.descriptive.B.n, r.metric === 'peakRssBytes' ? 144 : r.variant === 'F4' ? 288 : 432);
  }
  const originalRow = complete[0]!.observations[0]!;
  assert.deepEqual(result.descriptiveRows[0], { ...originalRow, variant: 'F4', latencyMeanMs: originalRow.latencyDurationsMs[0] });
  assert.notEqual(result.descriptiveRows[0]!.latencyDurationsMs, originalRow.latencyDurationsMs);
  assert.ok(result.limitations.some(x => x.includes('no finite-sample')));
});

test('one regressed variant holds the whole family despite improvement in the other', () => {
  const family = familyFixture(), result = analyzeFamily(family, cohorts(family, ['improve', 'regress']));
  assert.equal(result.status, 'HOLD');
  assert.ok(result.primary.filter(r => r.variant === 'F4').every(r => r.status === 'SUPPORTED_APPROXIMATELY'));
  assert.ok(result.primary.filter(r => r.variant === 'F5').every(r => r.status === 'HOLD' && r.meanDifference > 0));
});

test('degenerate non-integer contrasts in either job hold the family without point equivalence', () => {
  const family = familyFixture(), result = analyzeFamily(family, cohorts(family, ['degenerate', 'improve']));
  assert.equal(result.status, 'HOLD');
  assert.ok(result.primary.filter(r => r.variant === 'F4').every(r => r.sampleVariance === 0 && r.upperBound === null));
});

test('F5 A-label artifact triggers the global Holm16 gate even with sixteen improved means', () => {
  const family = familyFixture(), complete = cohorts(family);
  complete[1] = { ...complete[1]!, observations: observations(family.variants[1]!, 'improve', true) };
  const result = analyzeFamily(family, complete);
  assert.equal(result.status, 'HOLD'); assert.ok(result.primary.every(r => r.status === 'SUPPORTED_APPROXIMATELY'));
  const affected = result.aa.filter(a => a.endpoint.startsWith('F5/c2/1t/'));
  assert.equal(affected.length, 2); assert.ok(affected.every(a => a.pValue === .00001 && a.holmRejected));
  assert.ok(result.aa.filter(a => !a.endpoint.startsWith('F5/c2/1t/')).every(a => a.pValue === 1 && !a.holmRejected));
});
