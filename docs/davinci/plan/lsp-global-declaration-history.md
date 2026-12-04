# Global declaration response history

This slice reconciles the three `regression-held` rows in the pinned 255-row LSP
history ledger. The blocker was #13384, fixed by #13889
(`7c868fc07770f0e552375c4d348e09103a5a2150`). It adds response witnesses for the
existing implementation. The other 252 ledger rows and all prior response
oracles stay byte-identical to `70d043ca33307ce285157ed39a3f9ddc9bd62e4f`.
Protected qualification also exposed a pending-edit virtual-cache defect; the
[source-revision correction](./lsp-virtual-source-revisions.md) fixes that defect
while retaining the original complete `.art` reference assertions.

| Historical fix                                     | Complete response witnesses                                                                                                                                                                                                                                                                                |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `22a49aca2fb9331217d59511fbd6cf4f2414cd04` (#3011) | `ambient-global-slot-host-3011` and `ambient-global-component-props-3011` retain every authored file byte and the complete initial diagnostic payload from the existing `lsp/regression/declared-global-slot-host` and `lsp/regression/declared-global-component-props` fixtures.                          |
| `a0e0efd776d16ed02c659ee58c3bc41f041ba299` (#3013) | `global-declaration-file-events-3013` checks the complete initialize capabilities and declaration watcher registration with `fileRename: false`, then alternating complete diagnostic states after declaration create, watched change, rename, delete, watched create and watched delete.                  |
| `37d5c18c2af7f0d75e225b77250e0a4e677570e6` (#3015) | `global-declaration-excluded-and-nuxt-events-3015` uses a client without dynamic watcher registration. Excluded dependency/build/metadata declarations cannot provide the component to a fresh host version; hidden `.nuxt` declarations refresh the existing open host after create/change/rename/delete. |

The expected diagnostics come from the preserved complete prior fixtures, not a
capture of this candidate. The lifecycle cases alternate valid and invalid
providers, so an unchanged prior diagnostic packet cannot satisfy the next
transition. The excluded-tree control uses imports that resolve to the real
component from each directory. All URI/version fields, diagnostic order and
optional-field absence remain significant.

The initialize capability expectation retains the complete existing capability
packet, with the source-defined effects of explicit `formatting: false` and
`fileRename: false`. The dynamic registration expectation retains the complete
dependency watcher packet. `relativePatternSupport: false` distinguishes this
registration from the separate configuration-watch controller.
The first registration observation explicitly awaits one server request before
comparing its complete packet; the helper's existing timeout stays in effect.

Declaration suffixes also determine TypeScript module identity. An augmentation
of `vue` in `.d.cts` targets Vue's require wrapper, while the ESM host imports its
other wrapper. The initial candidate incorrectly assumed that augmentation would
produce the same prop error. The complete failed observation, source/binary
identity, and immutable candidate revision are retained in
`global-declaration-module-mode-3013/observed-2224-failures.zip` with its hash in
`oracle.json`. All 343 prior sessions and both new `.d.ts` repros passed that run.

The corrected positive `.d.cts` inputs augment the shared public
`@vue/runtime-dom` module. Nine independent TypeScript CLI cases retain exact raw
diagnostics for all three declaration suffixes, both Vue module targets, and
valid string-prop controls. Their compiler/Vue package bytes are pinned. They use
the identical authored tsconfig and package linking as the LSP sessions, with no
package manifest overriding module mode. A separate `.d.cts` `vue` augmentation
and fresh host version witness that the require wrapper does not falsely become
authority for the ESM component.

The existing Rust tests retain cold-scan sharing, excluded-tree filtering, hidden
declaration discovery and create/rename/delete invalidation. The additional
`invalidation_during_cold_lookup_discards_the_old_generation` test invalidates the
existing private cache while its cold lookup is active and checks that only the
new generation is cached. It adds no production callback or storage.

`lsp-global-declaration-fix-history.test.ts` validates source build identity and
compares all four sessions without response projection or sorting. The existing
shared history runner also loads the new sessions. Fresh source-built runtime
Actions must pass before merging this slice. These are legacy response fixtures;
they provide no native acceptance credit and do not establish broader provider
history or whole-product migration completion.
