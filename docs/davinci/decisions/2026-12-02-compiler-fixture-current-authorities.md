# Preserve current compiler behavior in fixture coverage

Full Check run [46890300716](https://github.com/ubugeeei-prod/vize/actions/runs/46890300716),
coverage job `143492288962`, found two stale authorities at main
`4a5515f110d01f8a7638e657203c3e0c924112a3`: 743/745 fixture cases passed.
Replaying the unchanged source locally produced the same failures. Neither
failure calls for reverting the current compiler behavior.

## The two authorities

- `vapor/v-if`, `v-if/v-else-if/v-else`: the historical packet describes
  the outer false branch as `FALSE_SINGLE_ROOT` (flag 5). The hydration fix
  [#14274](https://github.com/ubugeeei-prod/vize/pull/14274) correctly marks it
  `FALSE_ELSE_IF` (flag 13). The complete source-built current packet is retained
  beside the existing `vapor-else-if-shapes` regression. The live official
  `@vue/compiler-vapor` 3.6.0-rc.17 compiler emits outer flags 301; its low four
  shape bits are 13. The live oracle compares those shape bits explicitly.
  It also requires the whole successor to equal the historical packet with
  only that outer flag and its name changed; all other bytes stay exact.
  Existing additional scope/key bits and template spelling are not claimed
  as byte parity by that check. The original hydration/update oracle for
  both Vize lowering lanes remains in `else_if_hydration.rs`.
- `sfc/script-setup`, `array with as const`: the fixture calls a global,
  unimported `ref<SortType>()`. Its result is `setup-maybe-ref`, so the template
  reads `_unref(sortType)`. The historical `.value` packet assumes a known Vue
  ref factory. The successor is the complete independently generated
  `@vue/compiler-sfc` 3.5.35 output, replayed byte-for-byte by the live oracle.
  The same input also produces `_unref(sortType)` in official rc.9 and rc.11.

`expectation_successors` now selects these two packets only for their exact
historical file, case name and source input. The existing KeepAlive authority
uses the same matching rule. Tests verify that every other packet remains
unchanged, counts/input/error metadata stay intact, and a name-only match
cannot replace different input. Original snapshots are retained unchanged.

## Validation and scope

The same original fixture-coverage executable now passes 745/745:

| Product | Passing cases |
| ------- | ------------: |
| VDOM    |       461/461 |
| Vapor   |       117/117 |
| SFC     |       167/167 |

Its minimum counts, empty known-failure list and comparison normalizer are
unchanged. The two live upstream authority tests pass with exact package
versions. Compiler and runtime source are unchanged; this is a test-authority
correction, not performance or migration evidence.

Reproduction: `cargo run --profile ci -p vize_test_runner --bin coverage -- -vv`
and `node --test tests/tooling/compiler-coverage-authorities.test.ts` after
installing the repository's pinned UI oracle graph. Hosted qualification is
required before integration.
