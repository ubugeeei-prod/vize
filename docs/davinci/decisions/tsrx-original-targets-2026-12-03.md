# Original TSRX regions on SSR and Vapor

This source prototype adds real module assembly for the existing bounded static
SSR and Vapor effect families. It does not complete either target. The source is
a separate descendant of `5452bc76eb980a1c5ac56c2b1bd1979f071b3a1e`; it contains
neither the source-map prototype nor the `9d`/`5194` performance candidates.
The dependency's focused correctness proof is not proof of these additions.

`TsrxL2Templates::original_regions()` alone issues a borrowed `OriginalRegion`
from its own immutable region slice. The carrier retains the actual module and
lowered region; a source, detached artifact, foreign region, or diagnostic
analysis cannot construct it. L3 privately pairs that capability with the
existing target effects kernel in `PreparedSsr` or `PreparedVapor`. L4 encodes
the same facts through the existing target walk. Existing SFC custody, style
refusals and setup policies remain separate and unchanged.

The module assembler copies the existing admitted component form, setup,
parameter metadata and directive prologue. SSR attaches its prepared server
function to the actual `defineComponent` result. Vapor keeps static template
factories inside each component closure and returns real blocks from setup.
Its fresh component receives explicit `__multiRoot = false` only after the
existing multiple-root lifecycle refusal. No SFC descriptor or File is invented.

Unused parameters and declarations can also shadow generated names. Two L1 queries share the original host and retained-region grammar walker.
The runtime query still excludes erased grammar. The new target guard uses all
actual syntactic binding identifiers, including type-only import aliases: those
can collide with generated imports in the emitted TypeScript before erasure.
Both queries retain exact UTF-8 spans.
This is an auxiliary AST traversal for the new targets, not a claim of an
observed zero-walk counter. The old DOM path does not call it. Existing DOM
helper bodies change only in visibility, and its required byte oracles remain.

| Target | Explicit runtime contract | Remaining boundary |
| --- | --- | --- |
| SSR | Vue/compiler/server-renderer 3.5.35 | Existing static HTML effects; dynamic children, bindings, components and control effects still refuse |
| Vapor | Vue/compiler 3.6.0-rc.9 | Existing static safe elements; multiple component roots and dynamic families still refuse |

The authored correctness controls are thirteen L1 name/span tests, nine L2/L3
ownership/effect tests, nine ownership compile-fail examples, and five public
L4 integration tests. The latter include seventeen complete real compiler
packets (nine SSR/eight Vapor), dynamic-range refusals, the lifecycle boundary,
eight value/type-binding collisions and exact host-only module identity. The ordinary eighteen DOM packets remain
mandatory and unchanged. Borrow diagnostic examples need actual owning-crate
qualification, not merely source presence.

The explicit TypeScript oracle requires a fresh Rust capture; it has no canned
native-output fallback. It compiles independent whole-SFC references with the
pinned official compilers and stock plugin, then checks three attribute contexts
per real TSRX module. SSR compares HTML, warnings, setup counts and a forbidden
context-read probe. SFC module registration is retained separately because it is
an SFC product fact. Vapor checks real component setup, cloning, complete node
trees, hydration identity, warnings and unmount. Two deliberate runtime mutations
must fail after an actual observation rather than at process startup. All raw
module packets, reference inputs, child streams, statuses and partial traces are
retained. This is original TSRX input evidence only when the fresh Rust capture
and its source/binary custody are actually authenticated by the owning campaign.

At this source stage all Rust, native-module and runtime-oracle controls are
authored but unrun. Only formatting, finite source review and the two owning
strict/noUnused TypeScript checks have run. No target/runtime, allocation,
performance, packaging, readiness or issue-completion credit is granted.

Before activation, review one bounded Actions protocol with the exact composed
source and all locks: owning library/Clippy checks, the named positive and borrow
controls, all old DOM packets, real public module captures, and both independent
runtime populations with no skips. Qualify old DOM behavior and cost against
the exact `5452` source under both ci-opt and the actual shipping release
profiles, including wall, instructions, allocations and normal CLI controls.
Retain every first failure; successful harness execution alone cannot grant a
zero-regression verdict. No build, Actions dispatch or ordinary merge is
authorized by this decision record.
