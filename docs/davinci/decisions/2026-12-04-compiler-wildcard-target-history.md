# Wildcard package types across public SFC targets

Refs [#6880](https://github.com/ubugeeei-prod/vize/issues/6880), original fix
`88fcf50776defe1e33b58a69f4161d57cea5b0b6` (#3843).

The existing `c8-wildcard-exports-types-3843` DOM input, options, package files
and complete result remain byte-identical. A companion integration test reuses
that authored case for DOM, SSR and Vapor, changing only the requested target.
Each result must contain the required string prop from `types/button.d.ts`,
the prop binding and declaration dependency, no runtime-module dependency,
no diagnostics, and the requested backend. Complete public result packets must
repeat exactly. DOM compares against its existing immutable snapshot; SSR and
Vapor compare against two newly observed complete snapshots.

The independent dependency guard compares the complete ordered inventory,
including the controlled ancestor config probe that the older portable Debug
packet omits. Only raw/canonical spellings of that controlled ancestor are
normalized; external or extra dependencies fail the comparison.

The two new snapshots were captured from source
`ad83acba388c14d9f1a95f86dab37226cecf45f1` by
[Actions 47357869247](https://github.com/ubugeeei-prod/vize/actions/runs/47357869247).
The actual Cargo-selected integration executable, copied before execution, has
SHA256 `412e77d01224a0b57c7243f388c7b42a2f86e69172e77dcd4491388a17a8406d`.
The matrix first/repeat and unchanged 1,810-case history test passed. Strict
test-target Clippy then failed, so that run is not an overall passing
qualification. The capture receipt records its source, tree, driver, lock,
actual toolchain, raw observation hashes and failed stage.

The expanded check exposed fallible test helpers outside `#[test]` callers.
Project writes, path canonicalization and explicit absent-project construction
now return errors to their test caller. They do not become compiler diagnostic
observations. The Vite helper keeps its original operations in a small module,
using the workspace string type. Case/Observation formatting, old snapshot
bytes, normalization and the cohort count remain unchanged. Requalification
must compare all old packets and the new captured packets without updating
snapshots, run the original pattern/null-export unit contracts, and pass
strict test-target Clippy.

This is bounded legacy regression coverage. It does not complete every
pattern/condition, dialect, option, consumer, native compiler path or the
whole-history review. No history ledger status, completion gate or native
acceptance count is promoted by this change.
