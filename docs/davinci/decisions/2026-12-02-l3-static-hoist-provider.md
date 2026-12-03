# Shared static and hoist eligibility in the L3 decision walk

This implements L3-2 of the [shared-decision sequence](./2026-11-19-6839-l3-shared-decisions.md)
for [#6839](https://github.com/ubugeeei-prod/vize/issues/6839). It qualifies the
provider before any production consumer changes.

## Provider and ownership

The opt-in `vize_l3/static-hoist-decisions` feature adds `static_owners` to the
existing `DecisionTables`. Each element/component row contains the exact
three-level static lattice, subtree/props hoist candidates, static nested
children, native descendants and namespace flags. Its payload remains five
bytes. The same canonical Enter/Leave walk synthesizes the rows in the existing
frames. It does not invoke the old L2 producer, build a second tree or reparse
expressions. Retained-expression constness remains the shared L2 query.

The completed `DecisionAnalysis` retains its original sealed L2 owner. The new
column is read-only through that owner, uses its original NodeIds and does not
authorize target admission. The older conservative `NodeDecision.static_level`
remains intact during the comparison stage; the exact lattice is
`StaticOwner.static_level`. Root/control placement options, hoist numbering,
cache slots and output spelling are still untouched.

The feature is disabled in shipped products. Its fields and work are removed
by `cfg` in their default builds, so this stage does not compute two static
analyses on a production path. The existing L2 analysis and all production
readers remain until L3-3a replaces them together.

## Equivalence

`static_hoist_decisions` compares every owner key and all five existing L2
static columns against the independent current L2 walk. It also checks the
subtree candidate against the exact static level, under all three target
policies. The committed battery covers 1,358 source combinations and 2,099
owners, including static/dynamic values, binding modifier precedence, reserved
keys, self-bound expressions, slots, comments, control regions, SVG and MathML
integration points. Empty/text-only owners have no invented rows.

With `client-server-decisions` also enabled, the suite compares the paired
client's shared columns with the independent L2 producer and separate DOM/SSR
walks at 4, 64 and 67 nodes. This exercises both paired builders at their
boundary. The server's existing SSR facts remain exact; original namespace,
slot-carrier and control refusals retain their complete errors.

At source `9c358343c6827a8f289867738745bc3adb513350`, local repository smoke
compared 891 Vue files / 737 HTML templates / 3,028 owners under all three
policies with zero differences. This sparse checkout sweep is smoke scope,
`closure_evidence=false`; it is not the canonical hydrated project corpus.
The 61 L3 unit tests and feature/paired all-test Clippy also passed.

The existing Actions lowering differential recipe now executes the feature
suite over the repository checkout and runs its compiler checks. Canonical
corpus and production output gates remain required for the later consumer.

## Optimized analysis replay

The example `static_hoist_profile` builds and validates seven fixed artifacts
before timing. The baseline executes the existing L2 static analysis plus
default L3 decisions. The candidate obtains both columns in the shared L3
walk. Both execute 50,000 iterations per process, preserve result checksums,
and use the same committed source and release profile.

Eleven alternating process pairs on macOS arm64 measured:

| Scope                              |     Median |
| ---------------------------------- | ---------: |
| Separate L2 + L3 analyses          | 552.046 ms |
| Shared L3 analysis                 | 511.611 ms |
| Median paired candidate/base ratio |     0.9269 |

Every pair improved (ratios 0.8605–0.9614). These are local analysis-only
measurements; they do not establish end-to-end production compiler speed or
canonical-corpus closure. [All raw samples](../evidence/2026-12-02-l3-static-hoist-analysis.json)
retain the exact source, inputs, counts, checksums and process durations.

Reproduction: build `cargo build --release -p vize_l3 --example static_hoist_profile`
and retain the executable; rebuild with `--features static-hoist-decisions`
and alternate both executables with argument `50000`.

## Remaining production move

L3-3a must expose the shared static producer without constructing unrelated
target-analysis columns, switch DOM's existing static readers, and remove the
old L2 hoist pass/field and duplicated backend eligibility in the same change.
Its corpus output, provenance/remarks, allocations and optimized instruction
counts must qualify before routing changes. This provider closes neither
#6839 nor #6840 and grants no native-output, zero-fallback or release credit.
