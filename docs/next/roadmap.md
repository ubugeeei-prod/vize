# Davinci — Roadmap

> **Scope update (2026-10-17):** the experimental MoonBit dialect, guest SDK
> and external component host described in older sections have been removed.
> These sections are historical design context, not current implementation
> commitments. See the [scope decision](./decisions/2026-10-17-vue-toolchain-scope.md). Vue compiler and editor quality takes priority.

> [!WARNING]
> Phases are ordered, not scheduled. No calendar commitments. A phase is done
> when its exit gate passes, and every phase merges to `main` continuously —
> there is no long-lived Davinci branch (decision 3: strangler with corpus
> gates). **The phases culminate in the v1 alpha go/no-go** (charter #24):
> v1 ships on the Davinci substrate. Work items are written for the
> agent-implements / maintainer-reviews regime (charter #25) with
> machine-checkable acceptance criteria. During migration, a replaced lane
> survives behind a flag only within its phase and is deleted at exit
> (charter #26); Fresco is feature-frozen; the former application-contract package is retired for the duration
> (charter #27).

## Standing gates (every phase)

- **Corpus parity** — the 142-project ecosystem corpus (executable inventory:
  [`fixture-compatibility-ledger.test.ts`](../../tests/tooling/fixture-compatibility-ledger.test.ts))
  passes with no new failures for every surface the phase touches. Output changes
  are byte-identical unless a waiver documents why the new output is correct;
  waiver ledgers start and end each phase empty. The bar is per-surface
  (charter #23): **compile surfaces hold the hard byte-parity bar** — emitted
  code behaves identically to Vue semantics, and compile waivers get the
  strictest review; **analysis surfaces (lint / check / semantics) gate on
  correctness and robustness** — documented, justified divergence from
  vue-tsc/eslint-plugin-vue behavior is acceptable, silent divergence is not.
  Vize-internal APIs, CLI internals, and dump/cache formats may break freely
  until contracts GA.
- **Benchmark budget** — end-to-end benches hold or improve; from phase 1 on,
  the phase-0 microbenches must localize any regression before merge.
- **No behavior change without a fixture** — per the language-engineering change
  classes; Folio dumps become the fixture format as stages come online.
- **Observability ships with the stage** — a stage that lands without its Folio
  page, provenance, and DevTool/inspector view is not done.
- **Footprint budgets** — RSS / cold-start / distribution-size ceilings hold
  alongside the speed budgets (charter #19).
- **Plan gates are normative** — the detailed exit gates in
  [the plan phase files](./plan/README.md) are the authoritative superset; the
  per-phase gate lines below are summaries, and any divergence resolves
  toward the plan files.
- **Assurance doctrine** (charter #21, [assurance.md](./assurance.md)) —
  exact-equality oracles only (assertion lint enforced), construct-matrix
  coverage for every surface the phase touches, mutation score held, empty
  waiver ledgers, and a reopened phase — not a ticket — on any regression of
  a deleted failure class.

## Phase 0 — Instrumentation and groundwork

The rearchitecture cannot start blind. No behavior changes in this phase.

- Criterion microbenches for the template pipeline: `vize_parser`,
  `vize_semantic`, `vize_atelier_core`, `_dom`, `_vapor`, `_ssr` (today: none) —
  measuring time **and memory**: allocation counts (promoting the profiler's
  allocation tracking to CI metrics), peak RSS per run, and node-size
  static assertions on hot types.
- Committed corpus baseline snapshot to diff every later phase against, plus
  the first **corpus expansion round** (charter #31): audit construct coverage
  against the matrices and add real projects for pug, JSX, Vapor, and
  petite-vue usage; every later phase re-audits for the surfaces it touches.
- Committed **Croquis consumption matrix** (which analysis products have which
  consumers — the [Semantic Engine](./semantic-engine.md#the-problem-measured)
  table becomes a tracked artifact) and a **rule-parity matrix** (which Patina
  rules run on SFC vs JSX today).
- `Span { u32, u32 }` type and the `SourceLocation` diet plan (deprecation path
  for per-node owned `source` strings and dead line/column fields).
- Folio dump harness skeleton (stage-dump → insta snapshot workflow) and the
  absorption of the croquis "VIR" debug dump as the croquis folio (deprecation
  alias in the inspector payload). Names are decided: Disegno / Impeto / Folio /
  `vize_davinci` (charter #11).
- Profiler upgrade: `profile!` spans gain pass × stage × block × source-span
  attribution and a stable machine-readable export (`ai_context` precedent) —
  the substrate for the DevTool flame views and the AI optimization loop.
- Assurance harness: the banned-assertion lint in CI, the `cargo-mutants`
  baseline, construct-matrix generators for the existing surface, and the
  normalized-printer rules that make exact full snapshots sustainable
  ([assurance.md](./assurance.md)).

**Exit gate:** benches in CI with recorded baselines; corpus baseline committed;
zero behavior diffs.

## Phase 1 — One arena, real expressions

The highest-leverage single change; everything later depends on it.

- Unify on `oxc_allocator` so template structures and oxc JS ASTs share one
  lifetime; `vize_carton` re-exports accordingly.
- `JsExpression` becomes a real, retained oxc AST parsed **once**; delete the
  parse-copy-reparse round trips (20+ sites) and the fast/slow scanner split.
- **Croquis's input layer is rewritten wholesale onto retained oxc ASTs**
  (charter #37) — expression access, identifier enumeration, prefixing
  consumers; tracker internals stay put until their phase-4 fact-group
  migration.
- Identifier prefixing (`_ctx.`, `$setup.`) moves from string rewriting to AST
  transformation.
- Node strings become `&'a str` / arena atoms; per-node owned strings and the
  manual `Drop` impls go away. The performance-doc interning claim becomes true.

**Exit gate:** corpus compile parity (byte-identical or waivered); compile bench
holds or improves — this phase should be a measurable win, not a wash.

## Phase 2 — L2 semantic IR and the pass manager

- Introduce the L2 typed dialect and the pass manager (const pipelines, debug
  verifiers, `profile!` per pass, **fusable/barrier pass declarations with
  fusion of adjacent single-visit passes**).
- Port the core transform lane: structured control flow replaces in-place
  directive rewriting; the codegen-node universe separates from the surface AST;
  raw `*mut` traversal is replaced by id-based traversal.
- The **DOM backend** is the first strangler target: it lowers from L2 while SSR
  and Vapor still run the old lane.
- New crates (`vize_davinci`, `vize_ir_l2`) are `no_std + alloc` from birth;
  `wasm32-wasip2` joins CI. Pass-manager observers (Folio-after-change dumps,
  timing, remark emission) land with the pass manager itself, so the DevTool's
  data feed exists from the first L2 build.

**Current execution ledger (2026-09-12):** [22 of 22 tasks are complete](./plan/phase-2.md#current-execution-ledger-2026-09-12), and phase 2 has exited.
P2-9 is complete: the hydrated corpus run compiled 41,580 files at zero
divergence and measured the retained-`None` residual at 11.73%. P2-11 is now
complete through [#5860](https://github.com/ubugeeei-prod/vize/pull/5860), so
there are no active blocked tasks. P2-16 is complete through
[#5927](https://github.com/ubugeeei-prod/vize/pull/5927): admitted JSX VDOM
roots select the L2 emitter first, with Relief retained for Patina and explicit
fallback cases. P2-12b is complete through
[#6056](https://github.com/ubugeeei-prod/vize/pull/6056): source-map-free DOM
compiles report the exact one-walk L2 build budget, with preserving fact
products folded before codegen and Vue 2 legacy sugar kept on its compatibility
pass-manager path. P2-17 is complete through
[#6057](https://github.com/ubugeeei-prod/vize/pull/6057), signing off the
internal L2 contract checklist with span, schema-version and provenance
witnesses. P2-20 completed the phase-exit evaluation through
[#6059](https://github.com/ubugeeei-prod/vize/pull/6059), deleting the P2-9
transform lane flag and recording the DOM compile allocation target miss with a
phase-3 blocker rather than loosening the ratchet.
P2-11 has 123 landed installments through
[#5860](https://github.com/ubugeeei-prod/vize/pull/5860).
Installments 84-123 open and close the production option surface the switch
needed: module output,
identifier prefixing, binding metadata, TypeScript erasure, component-name
self references, inline setup reads, inline root prop hoists, helper order,
template refs, constant-handler and constant-text decisions, `cache_handlers`
and printed-order cache slots, then extend that matrix through scoped CSS ids,
runtime names, option bundles, model/outlet families, the shared DOM battery,
the source-map-free production selector, L2 DOM section boundaries, in-tag
option routing, SFC namespace selection, ordinary comment output and source-map
requests handled around L2 with a verified compatibility map, experimental
in-tag comments, declarative custom-element patterns, bare static style merges
and disabled static-hoist routing, HTML re-entry close casing, the explicit
legacy selection guard, the audited DOM no-op `optimize_imports` selector and
the DOM legacy lane flag deletion. The
static custom-element predicate and parser-recovered SFC self-closing selector
edges now have L2 production witnesses. The
earlier increments pin the late directive, patch-site, component, hoist-order
and residual DOM corpus witnesses. Real Project Matrix run
`33531193323` recorded canonical hydrated zero-divergence evidence over 146
gitlinks, 143 ecosystem projects, 42,668 files and 42,279 compared templates;
the full production-lane switch is closed, and P2-20 owns the remaining
phase-exit gates.
The executable fixture inventory is 149 gitlinks / 148 ecosystem projects;
fixture checkout hydration is deliberately not a project-count source.

**Exit gate:** DOM corpus parity; Folio dumps for L1/L2 in fixtures; bench
budget; **fused compile-path traversal count measured at ≤ the pre-Davinci
pipeline's**.

## Phase 3 — L3 reactivity IR and backend convergence

- Generalize the Vapor IR into L3; Vapor lowers L2→L3 with full semantic
  context — deleting the run-then-discard double transform and the duplicated
  directive transforms. Vapor becomes the first consumer of the
  [reactivity lattice](./semantic-engine.md#the-reactivity-lattice--one-analysis-every-backend)
  and effect facts (`EffectGraph` finally reaches a backend); VDOM patch flags
  and SSR static planning derive from the same facts.
- SSR moves onto its decided thin L2→L4 path, reading the static partition as
  facts (charter #9); phase measurements retain veto power over the split.
- Structured emitters (L4) replace string-append codegen; **SSR and Vapor gain
  source maps**; SFC-level text-matching map recovery retires.

- Metamorphic test suite: semantics-preserving SFC mutations (attribute
  reorder, pass-through wrappers, text-node splits) must produce L3 folios
  identical modulo ids; the IVM oracle (incremental update ≡ from-scratch
  render) runs over L3 fixtures.
- The **executable L3 reference semantics lands in Lean** (charter #36) as
  the op reference's formal companion — spec, differential oracle against
  both backends, and the substrate for the lattice / effect-grouping /
  IVM-linearity theorems.

**Exit gate:** Vapor + SSR corpus parity; source-map coverage measured across all
three backends; Vapor compile bench improves (it stops paying for VDOM).

## Phase 4 — Consumer convergence

- **One virtual-language projection** on L2 replaces the two virtual-TS
  generators (canon + maestro) and unifies their source-map models; diagnostic
  assembly becomes a single post-pass over finished diagnostics.
- Patina's markup facade re-bases as a zero-copy L2 view, and the **rule engine
  re-targets the neutral core through the semantic-engine query API** — one
  rule corpus for SFC and JSX, with per-rule opt-outs only where semantics
  genuinely diverge. Reserved Svelte/Astro variants map to the input-dialect
  contract. Consumers stop reading `Croquis` fields directly; facts become
  demand-driven.
- Glyph is reimplemented on lossless L1 **with an intentional style redesign**
  (charter #41): the four corpus properties are the invariant exact gates, a
  written style spec pins every intentional decision as fixtures, and churn
  against old output is reported for review rather than gated. The byte
  scanner retires; pug arrives as an L1 dialect. Musea's art parser moves
  onto L0/L1.
- The projection's span-link model serves the tsgo/Corsa API, the
  content-mapper protocol, and Maestro from one implementation; deep analysis
  products land on the fact base: complexity over real template CFGs
  (cross-file via the component graph), app-level facts (route trees, typed
  route params, `definePageMeta`), and composed HTML-conformance checks.

**Early re-cut (2026-09-21):** phase 4 was re-cut into full contracts while
phase 3 is still live, because almost all of it reads only L2; 35 of its 39
tasks are startable now and 4 are gated on named phase-3 tasks
([phase-4.md](./plan/phase-4.md)). The phase still exits after phase 3.

**Exit gate:** `vize check` corpus parity; corpus lint-agreement; Glyph's four
corpus properties (idempotence, parse-preservation, lint-agreement, pug) hold
with an empty waiver ledger; the rule-parity matrix shows SFC/JSX convergence
(neutral-core rules run on both); **every computed fact group has ≥1 consumer
or is demand-gated off**.

## Phase 5 — Incrementality substrate

- Stage artifact keys (block-granular, `cache_identity`-style, span-relative so
  edits above a block change zero keys) become the shared cache identity; #698
  (block-level virtual TS reuse) and #699 (Corsa session reuse) land on top.
- The resident tier (Maestro, check-server, watch) moves onto **salsa**
  (charter #10): block content keys as the firewall queries, durability layers
  for `node_modules`/config vs open buffers, explicit interning GC and memory
  bounds. One-shot CLI stays on the fused pipeline.
- Maestro request paths consume cached L1/L2 artifacts instead of re-running
  `parse_sfc` per request (63 sites today); keystroke cost becomes proportional
  to the edited block.
- **Incremental-vs-clean equivalence runs in CI** over the corpus from the
  first salsa-backed release (the rustc 1.52.1 lesson: verification on from
  day one, not retrofitted).

**Early re-cut (2026-09-21):** re-cut into full contracts alongside phase 4;
11 of its 19 tasks are startable now and 8 are gated on named phase-4 tasks
([phase-5.md](./plan/phase-5.md)). The phase still exits after phase 4.

**Exit gate:** measured LSP latency budgets (keystroke → diagnostics, hover,
completion) on large corpus projects; RSS / cold-start / idle-CPU ceilings
hold; cache-hit accounting in perf tests; **LSP conformance + multi-client
smoke suite passes (Neovim headless, Helix, Zed alongside VS Code)**.

## Phase 6 — Extension contracts GA

- Publish the three contracts (input dialect, expression dialect, output target)
  with versioned contract surfaces and explicit compatibility classification. The retired classifier provides no current acceptance.
- One reference foreign consumer validates each boundary: the **MoonBit
  expression dialect** (charter #28 — its first real implementation, and the
  first external validation of the `ExprRef` abstraction; budget review time
  for abstraction fixes discovered here) and a non-JS host target exercise
  with Volt.

- The **JS plugin tier** (charter #29) GAs alongside: the custom-rule SDK over
  the L2 neutral-core view and fact query API (napi batched execution,
  per-plugin cost attribution, content-keyed caching), validated by real
  user-land rules; spiked earlier during phase 4/5 consumer work.

**Early re-cut (2026-09-21):** re-cut into full contracts alongside phases 4
and 5; 10 of its 16 tasks are startable now and 6 are gated on named
earlier-phase tasks ([phase-6.md](./plan/phase-6.md)). The phase still exits
after phase 5.

**Exit gate:** contracts documented with semver policy; at least one external
consumer builds against a tagged release without patching vize internals; one
real-world JS custom rule runs cached and cost-attributed.

## Risks

| Risk                                         | Mitigation                                                                                           |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Parity drift discovered late                 | Corpus gate per phase, not per program; waiver ledger must be empty at phase exit                    |
| Perf regression hides in end-to-end noise    | Phase-0 microbenches localize; budgets are merge gates, not dashboards                               |
| Strangler stalls mid-way (two lanes forever) | Each phase deletes the code it replaces at exit; deletion is part of the gate                        |
| Scope creep toward in-tree multi-framework   | Decision 1 recorded; external dialects validate contracts, never merge                               |
| Bus factor                                   | These documents + Folio dumps keep every stage inspectable; aligns with `docs/project/redundancy.md` |
