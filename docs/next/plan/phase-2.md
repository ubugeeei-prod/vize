# Phase 2 — Disegno and the Pass Manager

Historical implementation plan: the `davinci-opt` host described below was retired under #6832. Its typed Dump and pass-manager witnesses remain; current product capture is `vize dump`.

> [!NOTE]
> **Re-cut 2026-08-17 at the phase-1 exit**, per the [plan README](./README.md)'s rule: a provisional task cannot be picked up for implementation until it carries the full contract. The compressed blocks are now full tasks in [phase-2-tasks.md](./phase-2-tasks.md) (Deliverable / Steps / Acceptance / Deps / Non-goals); IDs are stable, two tasks split with sub-IDs. **Thesis:** phase 1 made the substrate honest — one pooled arena, expressions parsed once, 8-byte spans, no owned strings in nodes. Phase 2 spends that substrate on a **semantic IR (L2, Disegno) and a pass manager**, moves the **DOM backend** onto it as the first strangler target, and turns traversal count from an aspiration into a gated, machine-independent number. What phase-1 measurement changed relative to the provisional text is listed below — this is the record that the re-cut re-cut something.

**The per-task contracts live in [phase-2-tasks.md](./phase-2-tasks.md)** — Deliverable / Steps / Acceptance / Deps / Non-goals for all 22 tasks. This file keeps the phase-level record: what the re-cut changed, what phase 1 carried in, the TODO index that links into those contracts, and the exit gate. The two are separate files because the contracts alone exceed the repository's 350-line source-length budget (`tools/moon/cmd/source_file_lengths --max-lines 350`), which plan files are not exempt from.

## What the re-cut changed

Each item is a scope or design change forced by something phase 1 measured or landed, not a reformat.

1. **`Drop`-free is a hard constraint on every L2 type, and it is already enforced.** P1-10 collapsed `vize_carton::{Box, Vec}` onto `oxc_allocator::{Box, Vec}`, whose const assertion rejects `Drop` payloads — and that assertion caught two real violations during P1-10 (`Vec<'a, TextPart>`, `Vec<'a, ArtVariant>`), both fixed at the source rather than waived. P2-1 and P2-5a therefore state Drop-freedom as a construction rule with the container assertion as its enforcement, and carry the `grep`-zero-for-`impl Drop` acceptance P1-10 established.
2. **`ExprRef` must answer the retained-`None` classes — and that is why P2-5 splits.** The provisional two-variant enum assumed every expression has a retained oxc AST. P1-5 measured otherwise: `SimpleExpressionNode::js_ast: Option<JsExpression<'a>>` is `Some` only when the content parses as **one complete** TS expression covering the whole text; v-for values, v-on statement bodies, nesting-guard-refused text and invalid text are `None`, and P1-9 measured **11.73%** of `rewrite_expression` calls on the corpus landing in exactly those classes. A two-variant `ExprRef` has nowhere to put them. **P2-5b** is now a task whose deliverable is the decision, with the escape variant's pessimal semantics required from day one (the prior-art LLVM `undef`/`poison` rule).
3. **Phase-2 targets are pinned at phase start, by a task that owns it — and there is no walk baseline to pin against yet.** P1-13 could not tick "compile bench improvement ≥ target pinned at phase start" because no target and no phase-start baseline ever existed. Worse for this phase: the provisional P2-12 said "compare against the P0-3 walk baseline" — **P0-3 recorded expression re-parse counts, never walk counts**, and the `[traversal]` section of `budgets.toml` is empty and reserved. **P2-12 splits**: `P2-12a` is a phase-start task with no dependencies that records the pre-L2 walk baseline with its own probe (the P0-3 `expr_parse_probe` precedent), fills `[traversal]`, and pins the phase-2 target before the work that could bias it; `P2-12b` carries the original fused-build-path scope and is gated by it.
4. **Alloc counts are the enforced ratchet, so every new bench in this phase lands with its measured count.** P1-13 fixed `bench-compare.mjs` to gate `budget.allocs` exactly and independently of the wall side (machine-independent), and a seeded `0` now fails loudly. Every task here that adds a bench (P2-3's zero-cost check above all) carries that as an acceptance clause. Wall times remain report-only until the Blacksmith recording, which is P0-4's still-open pending and **not** phase 2's to close.
5. **The verification patterns are named house patterns now, not inventions.** Where a task replaces a live lane it reuses the P1-6/P1-7/P1-9 shape by name: a `#[cfg(any(test, feature = "davinci-differential"))]` dual-run comparator inside the migrated read, process-global counters, a plain-suite coverage witness that fails on a cfg regression, and a corpus-runnable entry with an exact-pinned comparison count. Zero divergence required; divergence is investigated, never averaged (TS-25).
6. **Counter and budget laws are pinned by ordinary integration tests.** P1-5 and P1-7 landed their laws as plain `#[test]` binaries (`compiler/template/parser/tests/davinci_expr_parses.rs`, `crates/vize_atelier_{dom,ssr,vapor}/tests/davinci_expr_reparse_floor.rs`) precisely so they run inside the default `cargo test --workspace` CI job rather than a feature-gated lane. P2-3's fusion-group law and P2-12b's walk law follow that shape.
7. **Node-size asserts must carry `#[cfg(target_pointer_width = "64")]`, and P2-14 is the reason.** Every node-size assert in `vize_ast` already carries the guard, with the rationale recorded at `compiler/template/ast/src/relief/elements.rs:31-36` ("the wasm32 build is 32-bit"). P2-14 makes a `wasm32-wasip2` lane **required** for the new crates, so an unguarded pointer-dependent assert in `vize_davinci` or `vize_ir_l2` would break that lane by construction.
8. **`SourceLocation` is 8 bytes and `Position` no longer exists**, so P2-1's `Diagnostic` keys on `vize_carton::Span` and derives line/column only at rendering time. Diagnostic message text stays **owned** — the deliberate P1-10 exception (`CompilerError::message`) — because P1-11's arena/cache contract requires anything crossing a compile boundary to be owned, enforced there by `'static` assertions on every crossing type.
9. **Folio already exists; P2-4 extends it rather than defining it.** P0-10 landed `trait Folio { print / parse }` with `FolioMode::{Full, Display}` and mode-explicit round-trip laws (`davinci/vize_davinci/src/folio.rs:81`), `CroquisFolio`, and `davinci/vize_davinci/src/bin/davinci-opt.rs` whose usage is today `--roundtrip <file> [--stage croquis]` with `--roundtrip` **required**. `#[derive(Folio)]` must generate that trait's exact shape, and `--pipeline` extends that binary's argument parser (making `--roundtrip` and `--pipeline` alternatives rather than one mandatory flag).
10. **Three provisional citations were wrong against the tree and are fixed here.** The timing observer's schema is P0-11's [`profile-export.schema.json`](./profile-export.schema.json) (TS-15), not "the P0-4 schema" — P0-4 is `budgets.toml`. The transform steps live in `compiler/legacy/atelier_core/src/steps/`, discovered ordinarily through the Rust module **`vize_atelier_core::steps`**, and the enter/exit sibling-mutation driver P2-9 replaces lives in `src/lane/`, discovered from `lane.rs`. Historically, before the ordinary-module-layout migration, those files lived in `src/transforms/` and `src/transform/` and were wired with `#[path]`; those are historical locations, not the current tree. `vize repro` does **not** exist — P2-13 adds a command module and a `cli/vize/src/cli.rs` variant, it does not extend one.
11. **P2-11's flag is not a fallback, it is an unfinished deletion with an owner.** P1-13 recorded that phase 1 introduced no production fallback flag at all, and that the surviving old paths are unfinished deletions — enumerated in its gate with blockers. At re-cut time `VIZE_DAVINCI_DOM=legacy` was kept under charter #26 while the phase was live, but the exit gate named its deletion explicitly; P2-11's final installment deleted it, and the differential lane is what carries the remaining retirement risk.
12. **Matrix fixtures do not exist yet.** P2-15's oracle runs "over matrix fixtures"; `.x/commands/next/matrix-gen.rs` defaults to `tests/fixtures/davinci-matrix/`, which **is not in the tree** (P0-12 landed the generator, not the fixtures). Committing the generated plane is now a step of P2-15 rather than an assumption.

## Carried from phase 1

Phase 1 exited with named blockers. Each is stated here with the phase-2 tasks it touches; none of them is silently absorbed.

| Phase-1 residue                                                                                                                                                                                                                                     | Phase-2 tasks affected | How                                                                                                                                                                                                                                                   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **P1-8 scanner split resolved after the original phase-1 exit** — option 2 from `scanner-parity-report.md` deleted the byte scanner after the output-visible walk/scanner fixes landed ([#4365](https://github.com/ubugeeei-prod/vize/issues/4365)) | P2-5b                  | P2-5b still owns the expression-dialect capability contract. The phase-2 record remains historical: it named where the single implementation would live before the P1-8 follow-up resolved the blocker.                                               |
| **`steps/expression/reparse.rs` legacy chain alive** — 153 lines serving the 11.73% non-admitted rewrites                                                                                                                                           | P2-5b, P2-9            | Shrinking the class needs a wider retained contract, which is exactly P2-5b's decision. P2-9 **measures** whether region-structured lowering shrinks it, using the existing `retained::differential` counters. Deletion is not a phase-2 deliverable. |
| **No committed bench baseline reports; no phase target ever pinned**                                                                                                                                                                                | P2-12a                 | P2-12a pins the phase-2 target and the phase-start rev at phase start, before P2-9 merges. Recording Blacksmith wall baselines stays P0-4's open pending.                                                                                             |
| **`budgets.toml [traversal]` empty, reserved "Populated by P2-12"**                                                                                                                                                                                 | P2-12a, P2-12b         | P2-12a fills it from a measured pre-L2 baseline with the same machine-independence reasoning that made the alloc gate exact; P2-12b is gated by it (TS-22).                                                                                           |
| **`davinci-differential` lanes live "for one release"**                                                                                                                                                                                             | P2-9, P2-11, P2-16     | The phase-2 migrations arm the same lanes. Their retirement condition is restated at the exit gate rather than expiring silently.                                                                                                                     |

**Registry maintenance this phase owes** [`test-suites.md`](./test-suites.md), since a gate naming an unregistered suite is a plan bug: TS-22's _From_ column still reads `P2-12` and becomes `P2-12b`; TS-25's instance list (`P1-6/7 identifiers, P1-8 scanner, P4 projection`) gains the phase-2 instances P2-9, P2-11 and P2-16; and **the feed P2-18 produces has no registered suite at all** — P2-18 must add the entry in its own PR rather than cite an invented id.

**Current resolution (2026-08-25): registry maintenance is resolved.**
[`test-suites.md`](./test-suites.md) names P2-12b as TS-22's owner, lists P2-9 /
P2-11 / P2-16 as TS-25 migration instances, and registers P2-18's feed
contract as TS-52. TS-52 was authored with P2-18 but reached `main` through the
stacked integration [#4543](https://github.com/ubugeeei-prod/vize/pull/4543),
not a standalone P2-18 PR; that is a recorded deviation from the re-cut's
own-PR condition, not a rewrite of the original requirement above.

**Corpus operations note** (applies to every TS-11 run in this phase): corpus sweeps re-materialize `node_modules` inside fixture projects and stale ones corrupt hashes, so a run starts from clean fixtures (`git submodule status` all-clean, no `node_modules`) — see `corpus-baseline-notes.md` "Re-record 2". The phase-1 exit gate's recorded recipe is `node .x/commands/next/corpus-diff.ts --shards 2 --timeout-ms 600000`; the default 4-shard parallelism brushes the per-run timeout on the typechecker lane (soybean-admin), which is why the shard count is halved and the timeout raised.

## TODO index

Each ID links to its contract in [phase-2-tasks.md](./phase-2-tasks.md); what a landed task measured, decided and left open goes in [phase-2-records.md](./phase-2-records.md), one file per task. This index is the navigational entry point for the phase and the place a task's box gets checked — never before the PR that satisfies its acceptance criteria.

- [x] [P2-1](./phase-2-tasks.md#p2-1--vize_davinci-core-types) `vize_davinci` core types (`NodeId`, side tables, `Diagnostic`) — landed 2026-08-19; `NonZeroU32` niche, sparse-only side table with the densification trigger written down, owned-message `Diagnostic` with the P4-6 witness slot ([record](./phase-2-records/p2-1.md))
- [x] [P2-2](./phase-2-tasks.md#p2-2--pass-manager) Pass manager (const pipelines, classification, fusion) — landed 2026-08-19; every planning query is a `const fn`, both laws are compile errors and both were proven by compiling a violation ([record](./phase-2-records/p2-2.md))
- [x] [P2-3](./phase-2-tasks.md#p2-3--passobserver) `PassObserver` + the four in-tree observers — landed 2026-08-19; static dispatch so the un-observed path has no check at all, one profile span per walk rather than per pass, zero cost pinned by an alloc-identical bench pair ([record](./phase-2-records/p2-3.md))
- [x] [P2-4](./phase-2-tasks.md#p2-4--folio-derive--davinci-opt-pipelines) `#[derive(Folio)]` + `davinci-opt --pipeline` — landed 2026-08-20; the derive owns the mechanical trio only (`CroquisFolio` measured as unable to move, `BudgetObserver` is the first derived page), `--roundtrip`/`--pipeline` are alternatives with the roundtrip mode pinned byte-identical over the 14 P0-10 fixtures, TS-17 established with no-op bodies until P2-9 ([record](./phase-2-records/p2-4.md))
- [x] [P2-5a](./phase-2-tasks.md#p2-5a--vize_ir_l2-l2-op-and-type-family) `vize_ir_l2` L2 op and type family — landed 2026-08-20; two closed enums (`Op` region ops, `BindingOp` attached ops) with every region owned by its op, `ui.model` as the contract pair with the flow law on it, one `vue.*` op, `ExprSlot` reserved for P2-5b, and a hand-written `DisegnoFolio` page (the P2-4 derive boundary applied: derived pages are flat, L2 is region-nested) with the canary proved by injection ([record](./phase-2-records/p2-5a.md))
- [x] [P2-5b](./phase-2-tasks.md#p2-5b--exprref-contract-including-the-retained-none-classes) `ExprRef` contract incl. the retained-`None` classes — landed 2026-08-20; resolution (a): `Opaque` escape variant with the five pessimal laws written from day one (widening the retained contract stays open, made monotone-safe by exactly those laws), classes re-measured twice at 12.73% legacy with stable per-class shares, owned `js`/`opaque`/`foreign` folio payloads with the arena-reset replay law, and the `ExprDialect` per-file capability contract naming the #4365 seam without adding another scanner ([record](./phase-2-records/p2-5b.md))
- [x] [P2-6](./phase-2-tasks.md#p2-6--l2-verifier-v1) L2 verifier v1 — landed 2026-08-20; local checks only in one page-order walk (six-code catalogue L2V001–L2V006 documented in `folio-format.md`, rigor per `PassKind`), liveness through the P1-11 arena stamp with `check_live` as the recorded P2-5b seam, `VerifyObserver` debug/CI-only with the release ZST shape const-asserted, and TS-18 established: 15 invalid pages each rejected on its exact committed diagnostic ([record](./phase-2-records/p2-6.md))
- [x] [P2-7](./phase-2-tasks.md#p2-7--l1-vue-surface-tree) L1 Vue surface tree — landed 2026-08-20; new `vize_ir_l1` crate driven by armature's tokenizer, three-clause hole policy with the intra-tag `leading` deviation recorded, TS-19 pinned over a 42-fixture battery plus 2,148 truncation parses; the corpus-widened run is deferred to a fixture-hydrated machine ([record](./phase-2-records/p2-7.md))
- [x] [P2-8](./phase-2-tasks.md#p2-8--l1l2-vue-lowering) L1→L2 Vue lowering — landed 2026-08-21; conversion crate `vize_ir_l1_to_l2` (codename Ricalco; the MLIR conversion-library shape, so neither stage learns about the other), total over the whole L1 battery and every truncation of it with kept fragments on every failure, `v-for` split textually per P2-5b (`ForValue` assigned, never a JS parse of the whole value), hygiene scope tags and full provenance as `vize_ir_l2` side tables, TS-20 established with two new fuzz targets and a 12,215-file corpus sweep at zero failures ([record](./phase-2-records/p2-8.md))
- [x] [P2-9](./phase-2-tasks.md#p2-9--core-transforms-as-l2-passes) Core transforms as L2 passes — landed 2026-08-30; hydrated corpus residual re-measured at 11.73% over 41,580 compiled files, with zero differential divergence and the old expression lane left to P2-5b / exit-gate decisions ([record](./phase-2-records/p2-9.md))
- [x] [P2-10](./phase-2-tasks.md#p2-10--style-v-bind-ops) Style `v-bind()` ops — landed 2026-08-23; `vue.css-bind` with file-absolute spans, ricalco admission, committed SFC folio pin; compile path / css-var names untouched ([record](./phase-2-records/p2-10.md))
- [x] [P2-11](./phase-2-tasks.md#p2-11--dom-backend-on-l2) DOM backend on L2 — landed 2026-09-06 through installment 123; final PR [#5860](https://github.com/ubugeeei-prod/vize/pull/5860) deleted the DOM legacy lane flag and left the L2 DOM selector as the production path ([record](./phase-2-records/p2-11.md))
- [x] [P2-12a](./phase-2-tasks.md#p2-12a--phase-start-baselines-and-pinned-targets) Phase-start baselines and pinned targets — landed 2026-08-19 at rev `232870a8`; DOM/SSR/Vapor ladder pinned in `[traversal]`, `[target.phase-2]` set, `walk-baseline.md` committed. One clause carried: the corpus `--check` is not evaluable by CI or a working tree ([record](./phase-2-records/p2-12a.md))
- [x] [P2-12b](./phase-2-tasks.md#p2-12b--fused-build-path--walk-count-instrumentation) Fused build path + walk-count instrumentation — landed 2026-09-12 through [#6056](https://github.com/ubugeeei-prod/vize/pull/6056); source-map-free DOM compiles now report the exact one-walk L2 build budget, with preserving fact products folded before codegen and Vue 2 legacy sugar kept on its compatibility pass-manager path ([record](./phase-2-records/p2-12b.md))
- [x] [P2-13](./phase-2-tasks.md#p2-13--folio-after-change-vize-repro-timing-json) Folio-after-change / `vize repro` / timing JSON — landed 2026-08-20; the ICE policy made real — per-file panic guard writing `repro.folio` (batch continues, exact file set pinned), the new `vize repro` command replaying to the same failure by exact equality, hash-gated `--folio-dir`/`--folio-after-change` dumps real on `davinci-opt` and pinned-empty on the build path until P2-12b, timing JSON through the P0-11 export validated by the TS-15 validator ([record](./phase-2-records/p2-13.md))
- [x] [P2-14](./phase-2-tasks.md#p2-14--no_std-boundary-audit--wasm32-wasip2-lanes) `no_std` boundary audit + wasm32-wasip2 lanes — landed 2026-08-20 for the original two libraries ([historical record](./phase-2-records/p2-14.md)); the current required TS-24 lane covers all four `#![no_std]` libraries (`vize_davinci`, L1, L2, L1→L2) with `--lib`, while L0 (`vize_shared_lib`, package `vize_carton`) and `davinci-opt` remain accepted std host infrastructure outside the claim ([current boundary](./no-std-boundary.md))
- [x] [P2-15](./phase-2-tasks-later.md#p2-15--metamorphic-suite-v1) Metamorphic suite v1 — landed 2026-08-21; four mutators in `vize_ir_l1_to_l2` test space, each with a written equivalence justification, conservative exclusion predicates and a per-mutator declared normalization (Display elision + attr-sort / text-merge / a cited condense mirror), TS-21 established over the newly committed 90-stub matrix plane (census pinned, staleness `--check` wired into TS-12 and proven to fail on an injected edit) and a corpus shard per PR (the two test-scripts submodules; full corpus 12,215 files × 179,992 mutations, zero divergences, run twice) with the scope proof — skips counted, a zero-mutation run fails ([record](./phase-2-records/p2-15.md))
- [x] [P2-16](./phase-2-tasks-later.md#p2-16--jsx-lowering-re-targets-l2) JSX lowering re-targets L2 — landed 2026-09-08 through [#5927](https://github.com/ubugeeei-prod/vize/pull/5927); JSX VDOM production now selects the L2 emitter for admitted roots, with Relief retained for Patina and explicit fallback cases ([record](./phase-2-records/p2-16.md))
- [x] [P2-17](./phase-2-tasks-later.md#p2-17--ir-contract-review-milestone) IR contract review milestone — landed 2026-09-12 through [#6057](https://github.com/ubugeeei-prod/vize/pull/6057); signed-off internal L2 contract checklist with span, schema-version and provenance witnesses ([record](./phase-2-records/p2-17.md))
- [x] [P2-18](./phase-2-tasks-later.md#p2-18--spolvero-feed-v1) Spolvero feed v1 — landed 2026-08-21; the feed is a serialization of P2-13's `FolioDump` (never a second page collector): `davinci-opt --folio-dir` writes `spolvero.json` beside the pages, the inspector payload and the wasm `analyzeSfc` result embed the same schema-versioned shape (L1 pages through `vize_ir_l1`, byte-faithful; L2 joins when P2-8 gives it a producer), the croquis alias pinned byte-identical for the first time, TS-52 registered and established ([record](./phase-2-records/p2-18.md))
- [x] [P2-19](./phase-2-tasks-later.md#p2-19--devtool-protocol-spike) DevTool protocol spike — landed 2026-08-21; decided **document over JSON-RPC**: the P2-18 feed document stays the unit on every surface — C-7's local server speaks content-mapper-style JSON-RPC whose `initialize` negotiates the feed `schema_version` before any payload is serialized (the only candidate that negotiates rather than refusing after the producer wrote everything), served files stay the at-rest form, the wasm playground keeps the P2-18 embedding, JSON-lines rejected (every named consumer reassembles the document anyway); spike deleted deliberately, measurements and reproduction recipe in the record ([record](./phase-2-records/p2-19.md))
- [x] [P2-20](./phase-2-tasks-later.md#p2-20--phase-exit) Phase exit — landed 2026-09-12 through [#6059](https://github.com/ubugeeei-prod/vize/pull/6059); all exit-gate lines evaluated with evidence and the P2-9 transform lane flag deleted ([record](./phase-2-records/p2-20.md))

## Current execution ledger (2026-09-12)

This is the current snapshot. The phase re-cut above and the per-installment
records are historical evidence and are not silently rewritten when current
counts or fixture availability changes.

- **Complete: 22 of 22 — P2-1, P2-2, P2-3, P2-4, P2-5a, P2-5b, P2-6,
  P2-7, P2-8, P2-9, P2-10, P2-11, P2-12a, P2-12b, P2-13, P2-14,
  P2-15, P2-16, P2-17, P2-18, P2-19 and P2-20.**
  Each completion is joined to its merged PR and current evidence in the
  [evidence index](./phase-2-records.md#current-completion-evidence-2026-09-12);
  review-only evidence is labeled there rather than presented as executable.
  P2-11 keeps the hydrated full-corpus differential contract pinned as
  150 DOM-output comparisons. P2-16 keeps the JSX L2-vs-Relief differential
  lane in the required check job; its retirement is re-dated at P2-20.
  P2-12b keeps the DOM build-path traversal target as an ordinary Rust
  integration gate over the ladder. P2-20 records the exit verdict and the
  charter #26 old-path deletion.
- **Active and blocked: 0 of 22 — none.**
- **Ready: 0 of 22 — none.**
- **Open and dependency-blocked: 0 of 22 — none.**
- **Executable corpus inventory:** 149 gitlinks, including 148 ecosystem
  projects, as asserted by
  [`fixture-compatibility-ledger.test.ts`](../../../tests/tooling/fixture-compatibility-ledger.test.ts).
  A worktree's initialized or uninitialized submodule count is transient and
  must not replace this inventory.
- **P2 exit verdict:** the gate below is fully evaluated. Real Project Matrix
  run `34682248135` supplies the hydrated DOM-corpus proof over 146 gitlinks /
  143 ecosystem projects; P2-11 deleted the DOM production selector, and P2-20
  deletes the transform-lane disarm flag so no in-phase production or test
  escape hatch remains. The L2 contract, traversal target, portability lane,
  differential lane, waiver ledger and corpus-expansion audit all have current
  witnesses named inline below. Phase 3 remains provisional until its own
  re-cut, per the plan README.

## Davinci describes the shipped pipeline — and cannot yet consume it (2026-08-19)

Recorded here rather than inside a task because it is a phase-level fact and no
single task owns it.

`davinci/vize_davinci/src/legacy_plan.rs` declares the three backends' template
traversals as [`Pipeline`] const data — `DOM`, `SSR` and `VAPOR`, each
`transform` followed by that backend's own descent, every pass a mandatory
barrier because that is what the pipeline is today. Each backend's
`tests/davinci_walk_baseline.rs` asserts the walks the P2-12a probe counted
equal `Pipeline::group_count()` of its plan on every ladder fixture, so a plan
that drifts from the compiler it describes fails — proven by planting a
one-pass `DOM` and watching `dom small: the measured walks disagree with
legacy_plan::DOM`. A description nothing checks is a comment.

### The constraint this uncovered, which P2-11 has to answer

The declaration was written in `vize_atelier_core` first, as a normal
dependency, on the reasoning that Davinci "shipping" was the point. **The
release gate rejected it**, correctly:

    vize_atelier_core cannot depend on deferred workspace crate vize_davinci
    — tests/tooling/moonbit-publish-crates.test.ts

`vize_atelier_core` is published to crates.io; `vize_davinci` is
`publish = false`, as `vize_ir_l2` will be (P2-5a's contract states it). A
published crate carrying an unresolvable dependency cannot be published at all.

This is **not** a packaging detail to work around. It is a hard precondition on
the strangler plan: **P2-11 cannot move the published DOM release graph onto
unpublished stage crates accidentally**, because `vize_compiler_vdom` is published
and a normal runtime dependency on `vize_davinci` or `vize_ir_l2` would be
unresolvable at release. The current P2-11 decision is a firewall, not a
rollout: stage crates remain unpublished while L2 DOM witnesses enter published
crates only as stripped dev-dependencies, and
`tests/tooling/davinci-stage-dependencies.test.ts` fails if a publishable crate
adds an unstripped Davinci stage edge. Publishing or folding the stage crates is
therefore a deliberate later switch, not an accidental by-product of an emit
installment.

Meanwhile the plans live in `vize_davinci` and the backends read them from
their **dev-dependencies** — the same shape `davinci_harness` already uses to
instrument published crates — so Davinci is exercised against the real pipeline
without entering anyone's release graph. What that buys is unchanged: P2-11's
target is measurable against a declaration rather than prose
(`dom_walks_max = 1` is exactly the claim that `DOM` becomes one group), and
P2-12b's swap is mechanical because the budget observer already counts what the
probe counts.

---

## Exit gate (machine-checkable)

- [x] **DOM corpus byte-parity on the L2 path, waiver ledger empty** — `node .x/commands/next/corpus-diff.ts --surface compiler --shards 2 --timeout-ms 600000` from clean fixtures: zero gating drift with scope proof matching the project manifest (TS-11). Evidence: Real Project Matrix run `34682248135`, job `s2 dom corpus`, artifact `real-project-davinci-dom-corpus`: 146 gitlinks, 42,668 files, 42,279 compared templates, zero divergences, zero L2 refusals, 16 old-lane hard-error skips, verdict success.
- [x] **Legacy DOM lane and its flag deleted** — grep zero for `VIZE_DAVINCI_DOM` and for the old DOM codegen entry; the transform lane flag likewise (charter #26). Evidence: P2-11 installment 123 deleted `VIZE_DAVINCI_DOM=legacy`; P2-20 deletes `TRANSFORM_LANE_FLAG` / `VIZE_DAVINCI_TRANSFORM` and `skipped_legacy_flag`, with the live-source scan pinned by `davinci-phase2-exit.test.ts`. Historical plan records intentionally keep the old strings as audit history.
- [x] **Traversal budget gated at or below the recorded pre-L2 baseline** — `budgets.toml [traversal]` populated by P2-12a and enforced exactly on the fixture ladder in CI (TS-22), with the walk law pinned by an ordinary integration test in the default `cargo test --workspace` lane. Evidence: `emit_budget_observer`, `davinci_s2_profile` and `davinci_s2_build_profile` pin DOM build walks at 1 and emit visits below the recorded baseline on every ladder row.
- [x] **Verifier, metamorphic, totality-fuzz and L1-fidelity suites green and required** — TS-18, TS-21, TS-20, TS-19. Evidence: the `clippy-and-test` Check workflow keeps `cargo test --workspace`, `davinci_lowering_corpus`, `davinci_dom_corpus`, JSX differential and the Vue 2 transform lane required; local P2-20 verification reran the targeted transform and ledger suites.
- [x] **L1/L2 folios in fixtures; typed pass tests in place** — TS-16 byte-exact in `Full` mode per derived type, TS-17 with at least one full normalized folio snapshot per landed pass. Evidence: `folio_derive_laws`, `dump_croquis`, `dump_collector` and the phase-2 record files keep the committed folio and pass-output witnesses.
- [x] **wasip2 and `no_std` lanes required for the four libraries (`vize_davinci`, L1, L2, L1→L2); L0/Carton excluded; boundary audit committed** — TS-24. Evidence: `davinci-portability-lane.test.ts` pins the `check.yml` step that builds `vize_davinci`, `vize_ir_l1`, `vize_ir_l2` and `vize_ir_l1_to_l2` for `wasm32-wasip2` and `--no-default-features`; `no-std-boundary.md` records the L0/Carton exclusion.
- [x] **IR contract review signed off** — P2-17's checklist committed with the mechanical half landed as tests (review point: the judgement half). Evidence: `p2-17.md`, `ir_contract_spans`, `stage_feed`, `dump_collector` and `spolvero_payload`.
- [x] **Phase-2 target pinned at phase start was met, or the miss is recorded with its blocker** — measured against `budgets.toml`'s P2 target table and the phase-start rev recorded by P2-12a. This line exists because P1-13 could not tick its equivalent; it may be ticked as a recorded miss only if the target was pinned before P2-9 merged. Evidence: P2-12a pinned rev `232870a83506cf3312cc8ef02e91c8b73ac12d2b` before P2-9; current DOM build walks are 1/1 and the non-control visit ratios are at most 0.63 against the phase-start table. **Recorded miss:** `dom_compile_allocs_ratio_max = 1.00` is breached by the current DOM compile bench (`small` 39→67, `medium` 264→594, `large` 573→1053, `stress-deep` 426→877, `stress-wide` 245→264, `stress-interp` 536→2264). **Blocker:** phase-3 owns the allocation payback while it replaces the remaining backend/consumer paths; the miss is not hidden by loosening the ratchet.
- [x] **Every bench added in this phase carries its measured alloc count** — `rust-script .x/commands/next/bench-compare.rs` reports zero breaches and zero seeded-`0` entries (TS-10; a seeded `0` fails loudly since P1-13). Evidence: `davinci-budgets.test.ts` reconciles every Davinci bench id; `bench-compare` is part of the required allocation gate for `s1_to_s2_lower_vfor_three_aliases`, `s1_to_s2_emit_von_two_per_bucket`, `s1_to_s2_emit_p2_11_dom_surface` and `patina_jsx_markup_one_root`.
- [x] **Differential lanes green and their retirement condition restated** — TS-25 zero divergence for P2-9, P2-11 and P2-16, with the phase-1 lanes' "for one release" life either honoured or explicitly re-dated. Evidence: P2-20 restates that verification-only `davinci-differential` lanes stay required until the first phase-3 task either deletes the corresponding old consumer path with zero-divergence evidence or re-dates the lane in that task's record; phase-1's one-release life has been honored by the stable releases through `v0.421.0`.
- [x] **Standing gates held throughout** — TS-1..9 unchanged, TS-12 matrices current, TS-13 assertion lint clean under its allowlist, TS-14 mutation scores held for the new crates, TS-15 profiler export validating, TS-26 counter law still pinned. Evidence: the P2-20 PR runs the Check, Benchmark, App E2E, CodeQL, Miri, pkg.pr.new and title-policy workflows; local verification reran the phase-2 ledger, source-length, traversal, transform and folio witnesses before opening the PR.
- [x] **Corpus waiver ledger empty and the phase-boundary expansion audit done** — C-14, C-16. Evidence: `corpus-coverage.md` records the hydrated 142/142 scan with MathML as the only matrix-only L2 element kind; the Real Project Matrix workflow audits formatter waiver owners and enforces the surface verdict; `glyph-corpus-*` tests consume every known formatter waiver and the current DOM corpus artifact records zero DOM output waivers.

_Correction 2026-09-22 (P3-17):_ the first exit line's evidence is the
template-compiler lane (`compile_template` in its default function-mode shape)
and it stands for those callers. It did not cover production SFC compiles:
measured by `davinci_production_reach`, no committed-fixture template compiled
through `compile_sfc` reached the L2 emitter on either shipping DOM shape,
because the selector refused every Croquis-carrying (`<script setup>`)
template and the module-hoisting SFC route never attempted L2. The ticked line
is left as recorded; the production reach and its closure are tracked in
[P3-17](./phase-3-records/p3-17.md).
