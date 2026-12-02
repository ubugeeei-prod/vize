# Prospective formatter protocol HOLD guards

`protocol-guards.ts` adds deterministic operational HOLD rules around the exact
frozen family16 analyzer. It does not edit or replace that analyzer. The adjacent
`statistics.ts` is a byte-for-byte copy with SHA256
`8b7e5db21f3d8bf746f9449918311a24e2e47ef66ebbdac0ff2408afb817f36e`.
Its copy and original remain unchanged.

No CLI, formatter, compiler build, host setup, OS lottery, actual campaign seed,
Monte Carlo analysis, source checkout or dispatch is performed by the guards.
The guards call the supplied frozen validation/hash/critical functions. That
validation deterministically replays the already registered schedule to verify
its identity; it does not draw a new schedule or run new Monte Carlo tests.
Tests use literal synthetic identifiers and deterministic fixture schedules.

## API and placement

Put the guard beside the frozen `statistics.ts`, for example
`.qualification/stats-family16/protocol-guards.ts`, and import that exact namespace:

```ts
import * as family16 from './statistics.ts';
import { assessProtocolGuards } from './protocol-guards.ts';

const guarded = assessProtocolGuards({
  family,
  cohorts, // both complete jobs, all four workload/lane cells each
  primaryAssessment, // untouched exact8b7 result; no decorated fields
}, family16);

// Publish guarded.overallStatus as the overall decision.
// Never substitute primaryAssessment.status when guarded says HOLD.
```

`FrozenAPI` uses type-only imports from the adjacent frozen module. Runtime
functions arrive through the supplied namespace; there is no hardcoded scratch
filesystem path. Bind this guard and the calling controller/protocol bytes in
the global registration before either B. Hash verification of the imported module
is the preparation/controller's responsibility; the guard additionally enforces
the registration's exact8b7 module binding and frozen policy.

The guard reconciles actual complete cohorts/custody with registered family,
source/plan hashes and all retained analyzer rows. It checks every slot's identity,
role, position, count, dense constituent arrays, statuses and evidence digest.
It checks the complete16-primary/16-AA families, original primary statistics,
actual AA observed differences and global Holm flags without rerunning MC.
Missing, duplicate, sparse, unknown or mismatched data returns overall **HOLD**.
Rejected raw cohorts remain in `retainedCohorts`; no unavailable C values are
invented. If derivation is unavailable, `inputValid:false` and reasons explain it.

For valid inputs, all16 dominance rows and all16 carryover rows are retained,
including384 stratum contrasts and3072 chronological contributor rows. Each
contributor includes current/previous role, slot/position, context, cost and both
evidence references. No candidate cost is adjusted and no observation is discarded.

## Frozen operational rules

Dominance is **strictly** `maxCenteredSquaredShare > 1/4`. Equality does not flag;
there is no adaptive rounding tolerance. Null/unavailable dominance information
is HOLD. Every dominance row retains its share, threshold, all24 primary D_h,
decision and reason. The threshold is a prospective diagnostic, not a CLT proof.

For every endpoint and each stratum, use only non-first A roles within each
block. Across all six legal role permutations there are exactly:

- four A roles after a B role;
- four A roles after another A role;
- two A1/two A2 and two position1/two position2 roles in each context.

The current role's latency cost is its constituent sum/k; RSS is that role's
separate RSS invocation. Define:

```
C_h = mean(A role cost after B role) - mean(A role cost after A role)
q   = t_(23,1-.05/(2*16))
CI  = mean(C_h) +/- q * sd(C_h)/sqrt(24)
```

This is **previous-ROLE context**, not a claim that each RSS process immediately
follows B: RSS follows the current A role's own latency session. The guard uses
the exported frozen t quantile. Tests independently verify the new tail using
an integer-power cosine-integral recurrence rather than incomplete beta.

An approximate interval strictly excluding zero causes HOLD. Constant nonzero
C_h causes HOLD without an interval. Constant zero is labeled only
`NO_OBSERVED_EVIDENCE`, with null t statistic and bounds; it creates no confidence
or equivalence point interval. An unusable nonconstant variance/statistic is HOLD.
All C_h, context means, eight contributors, sample variance, standard error,
t statistic, critical, bounds, flags and reasons are retained.

An underlying assessment HOLD, any primary/AA HOLD, any operational HOLD, or
invalid evidence keeps `overallStatus:'HOLD'`. Only a complete underlying
`SUPPORTED_APPROXIMATELY` assessment with all guards clear can retain that same
limited status. This is not an unqualified PASS or universal no-regression verdict.

## Familywise and causal limitations

The unchanged analyzer applies global Holm16 to AA at alpha0.05. These guards
apply a **separate** approximate two-sided Bonferroni16 carryover family at
alpha0.05. Their combined false-alarm probability is not claimed to be5%, and
the dominance threshold has no claimed hypothesis-test error guarantee. Extra
HOLD gates cannot override an underlying HOLD or increase primary false support.

The C test is approximate under independent-stratum/moment assumptions. It can
miss long-history, cross-block/stratum, candidate-side, transient or cancelling
effects. Neither clean diagnostics nor a1/4 share proves no interference, CLT
validity, stable variance, or absence of unseen tails. No A/A or C contrast is
subtracted from B. No new runs, offsets, trimming or favorable reruns are allowed.

## Synthetic verification

Strict TypeScript and tests use Node26/TypeScript6.0.3/@types/node25.9.2. Runtime
uses only Node builtins plus the supplied frozen namespace. Development dependency
symlinks point to the existing store; no downloads or worktree were created.

```
npm run typecheck
npm test
```

Tests cover an AA-balanced latent carryover (all AA permutation contributions
exactly zero, yet C detects it), strong candidate improvement with a dominant
stratum, clean/constant-zero/varying-neutral/constant-nonzero contexts, preserved
root HOLD, exact threshold boundary, independently checked critical, complete
contributor custody, no mutation, and seventeen sparse/role/position/count/source/
custody/unknown input faults. No analyzer/MC call or OS seed source is used.
