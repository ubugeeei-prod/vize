# Production static-owner analysis in L3

Status: implementation checkpoint; repaired-base runtime and performance qualification pending.

This implements a bounded L3-3a ownership transition. DOM preparation and
source-aware tooling now consume L3 static-owner facts. It does not complete
the backend unification or native production acceptance gates.

## Production ownership

`vize_l3::decision::static_owner` owns one static classification state, shared
by the existing target decision walk, a static-only DOM walk and the compact
static/complexity query. The old L2 static producer is removed. Retained
expression classification and the existing complexity rules remain in L2.
The optional target-decision column remains feature-gated, so this move does
not enable unrelated target analysis on a DOM or tooling request.
The old `vize_l2/composed-template-analysis` selector remains empty for Cargo
selection compatibility; it installs no L2 producer or native authority.

Conversion still selects and executes mandatory legalization below L2.
`mandatory_obligations` derives semantic work from the actual lowering;
upper orchestration does not interpret raw dialect capabilities. The full
observer plan selects before normalization, and direct DOM preparation
re-reads obligations after normalization, preserving the original behavior.
Schema-1 pass names, order, grouping, remarks and provenance are unchanged.

The upper DOM driver returns `PreparedDom`, which privately holds the exact
frozen lowering, mandatory facts and root-bound L3 static analysis. Emitters
accept that product, rather than an unrelated lowering/table pair. The five
static readers consume L3 rows directly. The existing position-sensitive and
target-specific structural hoist predicates remain unchanged. A borrowed
debug view retains the existing stage-capture spelling without copying or
allocating another fact table.

## Original and resident queries

The lower `ParsedTemplate` retains the existing single parse and lowering.
It consumes into an immutable `FrozenTemplate`; no API returns to the parsed
state. Only the upper closed `TemplateQuery` constructor attaches the fixed
L3 query, and Patina accepts that closed product. Raw syntax/source access
stays on the lower owner. A caller-created owner/payload tuple cannot provide
compiler evidence.

Compact resident storage retains the original inline bytes, sparse packed
keys and static provenance strings. Query values have a compile-time owned
type guard. No additional descriptor validation walk or successful-request
analysis is inserted. Disabled optional DOM facts remain an empty query
bound to the same original owner, with no analysis walk.

## Independent authority

The pre-migration standalone and compact producers are retained only behind
`davinci_test_support/static-facts-reference`, with mechanical import changes.
Their source checkpoint is `08ca0c722c520ad363e2910ff5c528f12c7ab706`:

- original static module blob: `6c3910a18bd7bca26c2e9aeb9854ac8434bccc77`
- original static implementation tree: `876e5b9b1d7fe217e8ebb4dee09fcb2923c9b68c`

Generated owner cases compare every field, ordered provenance, direct remark
emission and complexity. Deep externally constructed trees retain the
original stack-growth guard and small-stack controls. The original host-loop
empty-arm and file-owned loop-id regressions move above L2; no lower-to-upper
dependency is added. Existing snapshots, unsupported inputs and refusal
identities remain the authorities. The fault-injection API accepts mandatory
test facts only and recomputes genuine static decisions from the same root;
a distinct wrong-count control preserves that refusal.

The migrated CI recipe requires actual named harness successes and a nonzero
successful test count, including both moved regressions. It also runs the
closed-owner compile-fail controls. Lightweight source placement, dependency,
recipe and evidence checks do not substitute for those runtime checks.

## Qualification still required

All final Cargo checks and measurements must use the integrated repaired lock
and an exact physical source SHA. Builds from the earlier yanked dependency
base are excluded from acceptance evidence. Before publication:

- run the unchanged output, diagnostic, capture, refusal and mapped-emission
  authorities over the migrated readers and query paths;
- compare allocations and peak bytes against both the prior standalone and
  prior compact query, preserving all existing budgets;
- measure optimized whole requests with optional static analysis enabled and
  disabled, plus source-aware and resident requests against the actual base;
- retain alternating raw time samples and deterministic instruction evidence,
  with complete output fingerprints and no fallback credit;
- compose the retained render-expression lazy-region barrier if that operation
  is present on the integration base, including descendant facts and remarks.

The earlier analysis-only prototype timing is not a product performance claim.
`vize_l1_to_l2/examples/static_owner_dom_profile.rs` is an unchanged public-API
driver for both source revisions. Its separate observe/time/instruction modes
cover six whole DOM requests with static analysis enabled and disabled, bind
every sample to complete output fingerprints, and declare result destruction
inside timing but outside allocation/instruction windows. Preparing that driver
does not establish a measurement result.
No completion gate, floor, native authority or default backend route changes
as part of this ownership slice.
