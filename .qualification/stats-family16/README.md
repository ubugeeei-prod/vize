# Qualification-only F4/F5 family of sixteen arithmetic-mean endpoints

This is a new v2 scratch module. The original v1 directory and module hash
`036061c4ea0cfd803d22e0a55aaa6d5171d689428d14b0c88f13c83e4b5a566c`
remain unchanged. This directory executes no formatter and contains no actual
campaign seeds or measurements. Tests use only synthetic identifiers/numbers.

## Frozen family

`statistics.ts` exports `POLICY`, which cannot be configured by analysis callers:

- F4 and F5, each with `c2` and `optional-observer`, each with `1t` and `max`.
- Each variant/cell has 24 independently randomized strata. Each stratum assigns
  all six A1/A2/B permutations exactly once to its six chronological blocks.
- Each variant has 144 blocks/432 roles per cell, or 1,728 roles across four cells.
  A1/A2 use identical baseline executable bytes/path within its measurement host.
- Eight arithmetic-mean endpoints per variant, **one sixteen-endpoint family**.
- Primary zero margin and alpha 0.05: t(23) upper-tail probability `.05/16`.
- 99,999 conditional A-label Monte Carlo draws per variant/cell; both metrics share
  its legal label draws. **One global Holm correction across all sixteen AA tests**.
- Every raw role row, constituent latency, actual status and evidence hash is
  retained in `Assessment.descriptiveRows`; no trimming or cross-host medians.

The numerically calculated t critical is `3.0094539285447355` (within floating
roundoff). Tests independently check the df23 value with a cosine-integral
recurrence and df1/df2 analytical quantiles. It is the correct t quantile, **not a
claim that the finite-cohort statistic has an exact Student t distribution**.

## Preparation and collector API

Only preparation may build the three source-bound normal CLI artifacts. A1/A2
must use the same baseline path and bytes. No compilation belongs in measurement.
Sources, receipts, profile, immutable workload/config inputs, and raw custody
must be verified independently by the collector/reviewer.

1. Create the global registration **before either candidate workload**:

   ```ts
   const registration = createGlobalRegistration({
     analysisModuleSha256, freezeManifestSha256,
     variants: [
       { variant: 'F4', scheduleSeed, analysisSeed, binding },
       { variant: 'F5', scheduleSeed, analysisSeed, binding },
     ],
   });
   const globalHash = await archiveGlobalRegistration(path, registration, true);
   ```

   `binding` contains exact `baselineSourceSha`, `candidateSourceSha`,
   `driverSourceSha` (40 hex), `baselineExecutableSha256` and
   `candidateExecutableSha256` (64 hex). Both variants must share the same base
   source/bytes and driver source, and have distinct candidate sources. The four
   schedule/analysis seeds must be distinct independent crypto lotteries. The
   module, protocol/workload/config/artifact manifests and all seeds are frozen
   globally; there is no seed search or post-data family selection.

   `lotterySeed()` supplies 32 random bytes when explicitly called by the future
   preparation job. None was called to prepare this scratch implementation.
   Schedule/analysis streams use domain-separated HMAC-SHA256 counter output,
   with rejection sampling to remove modulo bias. This relies on cryptographic
   PRF pseudorandomness; a finite seed is not claimed to map mathematically
   uniformly over the whole schedule space.

2. Each dedicated variant job performs only baseline calibration, fixes its
   CPU/affinity/cache policy and all four repetition counts, and freezes its own
   plan **before its own first B**, without waiting for the other job's calibration:

   ```ts
   const plan = createVariantPlan(registration, 'F4', {
     hostManifestSha256,
     cells: [{ workload, lane, repetitions, expectedExitCode }, /* all four */],
   });
   const planHash = await archiveVariantPlan(path, plan, true);
   ```

   `hostManifestSha256` binds actual host/CPU/affinity/roots and baseline calibration
   receipts. `repetitions` is an integer from 1 to 128; it cannot change within a
   cell. Expected exit status is frozen per cell and need not be zero if the
   original check command intentionally returns a diagnostic status.

   Seeds and source bindings are taken from the global registration. The plan
   records its exact global registration hash, the host manifest, every cell and
   the complete realized `slots` array. Slot indices are zero-based:
   `{workload,lane,stratum:0..23,block:0..5,position:0..2,role:'A1'|'A2'|'B'}`.

3. Execute each variant's plan slots in their registered order, with all four
   workload/lane cohorts internally controlled on that job's one host. Emit:

   ```ts
   const row: Observation = {
     ...slot,
     latencyDurationsMs: [/* every k normal CLI duration */],
     latencyExitCodes: [/* all k actual statuses */],
     peakRssBytes, rssExitCode, // separate normal CLI RSS invocation
     complete: true,
     evidenceSha256, // complete raw stream/status/file/env/root/affinity index
   };
   ```

   Preserve failures, signals and incomplete evidence in raw custody; never
   replace slots or omit bad records to obtain a valid dataset. Those inputs
   cannot receive a supported statistical assessment.

4. Reconcile **both complete jobs**:

   ```ts
   const family = createFamilyPlan(registration, [F4Plan, F5Plan]);
   const result = analyzeFamily(family, [
     { variant: 'F4', observations: F4Rows, custody: F4Custody },
     { variant: 'F5', observations: F5Rows, custody: F5Custody },
   ]);
   await archiveFamilyPlan(path, family); // reconciliation, not preregistration
   ```

   Each `Custody` requires `globalRegistrationSha256`, `variantPlanSha256` and
   explicit true flags: `globalRegistrationArchivedBeforeEitherB`,
   `sourceDriverAndArtifactsVerified`, `completeRawEvidence`,
   `completeCorrectness`, `allFilesUnchanged`,
   `executableHashesVerifiedBeforeAndAfter`,
   `sourceProfileWorkloadsAffinityAndRootsVerified`,
   `noCompilationInsideMeasurement`, `scheduleArchivedBeforeB`,
   `noCarryoverAssumptionAccepted`, and
   `cltAndNoDominantStratumAssumptionsAccepted`.

   Every global seed/source/driver/binary/module/manifest binding is rechecked.
   Missing jobs, missing cells, duplicate roles/cohorts, sparse or incomplete
   constituent arrays, malformed costs, unexpected actual statuses, missing
   custody flags and incorrect archive hashes throw `ValidationError`. The caller
   must report that rejection as **HOLD**, including partial raw artifacts. Both
   cohorts are validated before inference; no partial supported result is exported.

All archive writes are exclusive (`wx`) and read-only. Artifact custody must
include their original bytes, hashes and trusted pre-B timestamps. File modes
and boolean attestations alone cannot prove timing or truth. A later combined
family archive never retroactively establishes registration or permits reruns.

## Arithmetic estimand and approximate inference

For each endpoint, a role latency is the sum of its fixed k constituent durations
divided by k. A role RSS is the separate process's peak RSS. A stratum contrast is:

```
D_h = mean_over_6_blocks[B - (A1 + A2)/2]
U = mean_over_24_strata(D_h) + t_(23,1-.05/16) * S_D/sqrt(24).
```

Fixed slot potential outcomes, no carryover/interference and independent stratum
lotteries make the contrast unbiased for average B-minus-A cost across the slots.
For stratum means theta_h and variances sigma_h^2:

```
Var(mean D) = sum(sigma_h^2)/H^2
E[S_D^2/H] = Var(mean D) + sum((theta_h-mean theta)^2)/(H*(H-1)).
```

Variance is conservative **in expectation**. Confidence coverage additionally
needs CLT/Lindeberg, non-dominance and variance-concentration assumptions. H=24
does not prove them. The analysis is **approximate**, not finite-sample,
distribution-free noninferiority. A dominant unobserved candidate-specific event
can invalidate the approximation despite clean A-label controls.

`SUPPORTED_APPROXIMATELY` requires every one of the sixteen upper bounds <= 0 and
no global Holm A-label rejection. A zero/identical-stratum variance gives
`upperBound:null` and HOLD, including non-integer contrasts subject to floating
mean rounding. A nonsignificant difference is not support. Reported dominance
shares are descriptive; they cannot verify unseen tails or the assumptions.

Conditioning on B positions leaves three independent A-order swaps per stratum,
or `8^24` legal assignments per variant/cell. Inclusive ties and corrected
`(1+tailCount)/(99999+1)` p values avoid zeros. A-label non-rejection is not
zero-margin equivalence and does not establish no carryover. The module applies
Holm once to all sixteen p values, never separately by variant.

Per-role nearest-rank p50/p95/p99, maximum, count and arithmetic mean remain
descriptive. Mean confidence bounds do not establish tail/maximum equivalence.
The jobs' host/period-specific causal effects cannot be compared by subtracting
cross-host medians. Old unresolved campaigns and independent deterministic
evidence remain separate. No result establishes universal functional/performance
non-regression, and no favorable reruns or post-data method changes are allowed.

References: [Imai](https://imai.fas.harvard.edu/research/files/matched-pair.pdf),
[Wu and Ding](https://arxiv.org/abs/1809.07419),
[Hemerik and Goeman](https://pmc.ncbi.nlm.nih.gov/articles/PMC6405018/),
[NIST incomplete beta](https://dlmf.nist.gov/8.17).

## Validation

Runtime uses only Node builtins. Node26, TypeScript6.0.3 and @types/node25.9.2
were used; development dependencies symlink the existing checkout's dependency
store. With those tools on PATH:

```
npm run typecheck
npm test
```

Tests cover both schedule balances, four seed guards, frozen source/driver/binary
identity, phase-specific exclusive archives, unbiased integer draws, independently
checked family16 criticals, missing/duplicate/incomplete job and slot faults,
global Holm16 behavior, full raw-row retention, synthetic improvement/regression,
degenerate variance and a one-variant A-label artifact holding the whole family.
