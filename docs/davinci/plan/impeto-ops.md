# Impeto Op Reference

Impeto is L3's shared backend contract. L2 owns the authored semantic tree;
Impeto owns the flat operation stream, explicit regions, state edges, effect
scopes, and the decisions that DOM, VDOM, Vapor, and SSR must not rediscover in
separate emitters.

This page is the human reference for the 24 stable operation mnemonics. The
normative executable companion is the independent Rust reference in
`tests/davinci_test_support/src/l3_reference/`, which
parses the same L3 Folio text and records the first VDOM/Vapor trace labels.
Folio remains the concrete interchange syntax; see
[`folio-format-impeto.md`](./folio-format-impeto.md).

## Program Model

An L3 Folio program has four order-bearing sections:

| section   | role                                                                     |
| --------- | ------------------------------------------------------------------------ |
| `regions` | Root and child regions. A child records its parent region and owning op. |
| `ops`     | Flat operation records: id, mnemonic, region, optional effect, and span. |
| `edges`   | Explicit ordering and dependency edges between op ids.                   |
| `effects` | Effect scopes owned by dynamic ops.                                      |

The phase name describes which invariants consumers may assume:

| phase         | meaning                                                                                                                         |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `built`       | L2 order has been lowered into L3 ids. Partition facts can exist beside the program, but optional scheduling has not committed. |
| `partitioned` | Static/dynamic partition decisions have been validated for downstream readers.                                                  |
| `scheduled`   | Effect/data ordering has been committed; backends consume the schedule rather than reordering on their own.                     |

`effect=-` means the op is structural or statically decided in the current
program. An effect id means the op participates in update ordering and owns or
belongs to an effect scope. `dom-order` keeps authored sibling/binding order,
`effect-order` keeps observable dynamic order, and `data-dependency` is reserved
for fact/schedule edges that are not DOM order.

## Operation Semantics

| mnemonic                    | source meaning                                                            | VDOM trace                   | Vapor trace                     | notes                                                                                                                                                                              |
| --------------------------- | ------------------------------------------------------------------------- | ---------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `l3.set-prop`               | Assign one named property, attribute, model channel, or sync target.      | `patch-prop`                 | `assign-prop`                   | Usually dynamic; `v-model` and `vue.sync` lower here until a later pass specializes them.                                                                                          |
| `l3.set-dynamic-props`      | Assign an object-shaped property bag or other dynamic prop group.         | `patch-dynamic-props`        | `assign-dynamic-props`          | Covers argument-less `v-bind` and CSS-bind carrier facts in the first lowering slice.                                                                                              |
| `l3.set-text`               | Set literal text, interpolation text, or `v-text` output.                 | `set-text`                   | `text-effect`                   | Literal L2 text can stay effectless; interpolation and `v-text` are dynamic.                                                                                                       |
| `l3.set-event`              | Attach an event listener and its modifiers/options.                       | `patch-event`                | `listen`                        | The op records listener placement; later passes may split handler shape decisions into facts.                                                                                      |
| `l3.set-html`               | Assign trusted raw HTML from `v-html`.                                    | `set-html`                   | `html-effect`                   | Always a dynamic sink unless a future verifier proves a static authored value.                                                                                                     |
| `l3.set-template-ref`       | Publish a template ref binding for backend materialization.               | `set-template-ref`           | `template-ref`                  | Reserved in the op family before the lowering path starts emitting it directly.                                                                                                    |
| `l3.insert-node`            | Materialize a host node in the current region.                            | `create-element`             | `create-node`                   | Used for elements and comments in the first L2 to L3 lowering slice.                                                                                                               |
| `l3.prepend-node`           | Materialize a host node before the current insertion point.               | `prepend-node`               | `prepend-node`                  | Reserved for anchor-sensitive insertion decisions.                                                                                                                                 |
| `l3.directive`              | Apply a Vue runtime directive or directive-like marker.                   | `apply-directive`            | `directive-effect`              | Covers generic directives plus `v-once`, `v-memo`, `v-show`, and `v-cloak` in the first slice.                                                                                     |
| `l3.if`                     | Select one conditional child region.                                      | `branch`                     | `conditional-effect`            | Owns one region per branch; dynamic partition propagates into branch children.                                                                                                     |
| `l3.for`                    | Iterate a child region for a source collection.                           | `iterate`                    | `list-effect`                   | Owns the repeated region; keyed and unkeyed update laws are P3-11 work.                                                                                                            |
| `l3.create-component`       | Create a component boundary and pass its props, events, and slots.        | `create-component`           | `component-effect`              | Component children inherit dynamic partition in the first lowering slice.                                                                                                          |
| `l3.slot-outlet`            | Render or describe a slot outlet/scope bridge.                            | `render-slot`                | `slot-effect`                   | Used for L2 slots and slot-scope binding records.                                                                                                                                  |
| `l3.get-text-child`         | Resolve an existing text child reference.                                 | `get-text-child`             | `get-text-child`                | Structural reference op; it should not invent dynamic work by itself.                                                                                                              |
| `l3.child-ref`              | Resolve the first child anchor/reference for a region owner.              | `child-ref`                  | `child-ref`                     | Structural reference op used by backend scheduling and insertion.                                                                                                                  |
| `l3.next-ref`               | Resolve the next sibling anchor/reference.                                | `next-ref`                   | `next-ref`                      | Structural reference op used when stable insertion points matter.                                                                                                                  |
| `l3.set-child-value`        | Normalize an opaque JSX child value through the owning backend.           | `normalize-child-value`      | `child-value-effect`            | Appended stable tag 16; existing tags 0 through 15 keep their original meaning.                                                                                                    |
| `l3.render-expr`            | Evaluate retained host syntax with exclusively owned lazy render regions. | `evaluate-render-expression` | `render-expression-effect`      | Appended stable tag 17. Each replacement region has its own effect order; outer continuation depends on the host. Runtime target support remains explicitly qualified per backend. |
| `l3.evaluate-callee`        | Evaluate the original direct component value before authored props.       | `evaluate-component-callee`  | `component-callee-effect`       | Appended stable tag 18. Always dynamic; retains its own operand and target owner, without asset lookup or a synthetic `is` property.                                               |
| `l3.slot-probe-late`        | Probe the current value and retain later reads for a non-slot default.    | `slot-probe-late`            | `slot-probe-late-effect`        | Appended stable tag 19. A forwarded slot value is read again in the true arm; a fallback reads the original binding on every invocation.                                           |
| `l3.slot-probe-once`        | Evaluate one operand once, probe it and capture its resulting identity.   | `slot-probe-once`            | `slot-probe-once-effect`        | Appended stable tag 20. A fallback returns the captured value on every invocation without evaluating the original call again.                                                      |
| `l3.render-slot-probe-once` | Evaluate retained host syntax once, then apply the captured slot probe.   | `render-slot-probe-once`     | `render-slot-probe-once-effect` | Appended stable tag 21. Owned regions execute only where the original host invokes them; the original receiver, arguments and return control remain authoritative.                 |
| `l3.default-slot-value`     | Preserve the whole original function value as the default slot.           | `default-slot-value`         | `default-slot-value-effect`     | Appended stable tag 22. No extraction, eager function-body call or replacement function; zero render regions is valid.                                                             |
| `l3.slot-object-properties` | Define the original object property sequence in the final slots object.   | `slot-object-properties`     | `slot-object-properties-effect` | Appended stable tag 23. Retains computed keys, spreads, methods and accessors in order, without spreading a separately constructed object; zero render regions is valid.           |

The VDOM and Vapor labels above are intentionally small observations, not code
generation byte strings. They are the trace vocabulary used by the independent
Rust reference runner so semantic drift appears before optional passes rewrite
or schedule the op stream.

`set-child-value` carries the explicit JSX child role, currently minted only by
the Native client VDOM producer. It does not replace template interpolation or
`v-text`. The labels describe the symbolic reference trace; they do not grant
runtime admission to a backend or qualify the separate Vapor reference conflict.

### Original Values and Slot Uses

Tags 18 through 23 add distinct use contracts; tags 0 through 17 and their
trace bytes retain their meaning. A direct callee attachment occupies the page
position immediately after its component owner and before authored bindings.
The `create-component` record is the assembly header in this graph order:
its observation does not mean runtime creation precedes callee evaluation.
The runtime call evaluates the direct value, then props, then children, and
only then consumes those arguments. A thrown callee prevents later arguments
from being evaluated. All authored props, including `is`, remain separate.

The component's `component-resolution` and `component-children` literal operands
carry the explicit resolution and slots/array policy. Resolved asset names and
runtime Fragment values are distinct from legacy asset spelling; a consumer
must not reconstruct either policy from a name or reinterpret authored props
as a direct callee. These operands describe current neutral data, not original
source custody or native-admission authority.

A late probe preserves the original read expression. When the probe identifies
a slot value, the conditional's true arm reads that expression again; otherwise
each default invocation reads it later. A once probe captures the original
expression's value before probing and reuses that same value. The retained-call
variant places that capture around the original host result, without moving
its argument into a new lexical scope. The owning producer selects these
distinct roles; L3 and L4 do not classify source syntax to choose between them.

Retained function and object forms preserve their whole authored expression.
An original function body runs only when its caller invokes it, retaining its
identity, receiver, arguments and array return. Object properties are defined
directly in the final slots object after any generated implicit default;
deferred default children remain unread until invoked. Installing an accessor
does not invoke its getter. Later properties can
override the generated default without reading that default. Region existence
does not imply region execution: an original host can skip or repeat a region.
Each region starts its own effect chain; the outer continuation follows the
host operation rather than the last operation inside a replacement region.

The independent `trace/uses.rs` model checks original-value timing, forwarded
identities and accessor installation with mutation and repeated-invocation
controls. Its values are bounded symbolic identities, not a JavaScript engine.
The flat trace still records one vocabulary observation per graph op, not the
number or timing of runtime region invocations. Neither the symbolic trace nor
these controls establish backend runtime support, source completeness or new
formal proof results; the separate pinned Babel/Vue reference packets and
mounted candidate comparisons remain required.

## L2 Lowering Commitments

The first L2 to L3 bridge emits `built` programs. L3 op ids follow L2 page
order: owner op, a direct callee attachment when present, attached bindings,
then owned child regions. Every lowered op
also receives a partition fact beside the program, so SSR and later thin paths
can read canonical partition decisions without traversing L3 ops.

| L2 form                                                        | Impeto op                   |
| -------------------------------------------------------------- | --------------------------- |
| Element                                                        | `l3.insert-node`            |
| Component                                                      | `l3.create-component`       |
| Text                                                           | `l3.set-text`               |
| Interpolation                                                  | `l3.set-text`               |
| ChildValue                                                     | `l3.set-child-value`        |
| RenderExpr                                                     | `l3.render-expr`            |
| Direct component callee attachment                             | `l3.evaluate-callee`        |
| SlotProbeLate                                                  | `l3.slot-probe-late`        |
| SlotProbeOnce                                                  | `l3.slot-probe-once`        |
| RenderSlotProbeOnce                                            | `l3.render-slot-probe-once` |
| DefaultSlotValue                                               | `l3.default-slot-value`     |
| SlotObjectProperties                                           | `l3.slot-object-properties` |
| Comment                                                        | `l3.insert-node`            |
| If                                                             | `l3.if`                     |
| For                                                            | `l3.for`                    |
| Slot                                                           | `l3.slot-outlet`            |
| Named `v-bind`                                                 | `l3.set-prop`               |
| Argument-less `v-bind`                                         | `l3.set-dynamic-props`      |
| `v-on`                                                         | `l3.set-event`              |
| `v-model` / `vue.sync`                                         | `l3.set-prop`               |
| Slot content/scope binding                                     | `l3.slot-outlet`            |
| Generic directive / `v-once` / `v-memo` / `v-show` / `v-cloak` | `l3.directive`              |
| CSS bind carrier                                               | `l3.set-dynamic-props`      |
| `v-html`                                                       | `l3.set-html`               |
| `v-text`                                                       | `l3.set-text`               |

Dynamic partition creates an effect scope and an `effect-order` edge from the
previous dynamic op. Static partition leaves the op effectless. This is only the
initial lowering discipline; P3-10 extraction and later scheduling must either
prove the exported partition is preserved or rerun validation before consumers
read it.

The callee attachment and all six retained/probe use kinds (including
`render-expr`) remain dynamic even for a pure or literal operand. Lazily owned
regions preserve their dynamic barrier; purity alone cannot turn a callback's
VNode production into speculative hoist or cache work.

## Placement Alternatives

P3-10 keeps the choice of where an op's work runs as an overlay on the graph,
`Program::placements`, never as a rewrite of ops, regions, edges, effect
scopes, or operands. An op without a record runs `inline`, its canonical shape.
`vize_l3::placement::annotate` records the other shapes; every recorded
alternative preserves meaning, so choosing among them is a cost question only.

| placement | legal when                                                                                                                                                                                                   | update-model effect                                                          |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| `inline`  | always                                                                                                                                                                                                       | the op runs in its own effect scope when dynamic                             |
| `hoist`   | an `insert-node` whose attached ops and nested regions are literal elements, comments, or text; no `ref`, `ref_for`, `ref_key`, `key`, or `is`; owned by an `if`, `for`, slot, or component region           | the subtree is materialized once and re-inserted; its ops leave update paths |
| `cache`   | a dynamic `set-event` with one plain JS handler under a static name, and no `for`, slot, or component region above it                                                                                        | the handler is created once instead of re-bound                              |
| `group`   | a dynamic `set-prop`, `set-dynamic-props`, `set-text`, or `set-html` reading one direct reference (`a` or `a.b`) that its keyed effect-order predecessor reads, in the same root, `if` branch, or `for` item | the op joins the effect unit of the first op of that contiguous run          |

`group` walks only keyed predecessors: a dynamic op with no reactive read
re-runs only when its controlling region re-renders, where op order is fixed.
Contiguity means no other keyed op can be reordered by a group, and an
identical direct reference inside one lexical scope names one binding, so the
unit re-runs exactly when each member would have. Slot and component content
can mix scopes and never groups.

Exported partition facts keep describing canonical L3 because the overlay
never changes an op's effect scope. `L3V010` re-derives every recorded
alternative and every committed choice: a chosen `group` must stay contiguous
with its committed unit, and a chosen `hoist` may not sit inside another. The
independent Rust reference does not interpret placements yet; the legality
rules above are the semantic argument until extraction output reaches a backend
under TS-28.

## Try-Measure-Commit Extraction

`vize_l3::extract::extract` chooses among recorded alternatives, starting
from the all-inline plan. For each candidate in record order it performs the
placement on a trial plan, simplifies locally (a hoist removes its subtree's
effect units, a group merges its unit into the leader's and unions their keys,
a cache drops its unit), measures, and commits only under the pinned rule.

| metric          | role       | measure                                                                                |
| --------------- | ---------- | -------------------------------------------------------------------------------------- |
| `reactive-edge` | constraint | sum over effect units of the distinct keys each reads                                  |
| `update-path`   | constraint | per unit, members plus live ops an `if`/`for` member re-renders, times the unit's keys |
| `emitted-size`  | objective  | operand bytes + 21 per effect unit + 29 per hoisted root + 27 per cached handler       |

A key is one distinct reactive-read operand (kind plus source text): the fact
approximation in scope. The byte constants are the lengths of the Vapor-shaped
overheads `_renderEffect(() => …)`, `const _hoisted_1 = …` plus its use, and
`_cache[0] || (_cache[0] = …)`. A candidate commits when no metric exceeds its
tier epsilon, constraints judged first, and at least `required_improvements_min`
metrics strictly improve; ties keep the simpler shape. Every measured trial
spends one unit of the component's candidate budget; a candidate blocked by the
committed plan (`subsumed`, `not-contiguous`) or reached after the budget is
spent (`budget-exhausted`) is recorded as missed without measuring. Tiers are
the `[optimization]` rows of `budgets.toml`, synced field for field by
`davinci/vize_l3/tests/optimization_budgets.rs`.

The pass writes only `PlacementRecord::chosen` and is described as
`Preserved::ALL`. `vize_l3::optimize::OPTIMIZE` is the `s3` pipeline
`annotate-placements` then `extract-placements`; run through the pass manager,
each decision becomes one `s3.extract-placements` remark (registered in
`remarks-format.md`), and `PartitionAnalysis::stale` stays `None`. Under the
pinned zero epsilons a cache always costs 6 bytes more than the effect unit it
removes, so it is recorded as missed until a budget ratchet decides otherwise.

## Review Point

P3-5 lands before optional passes. A new Impeto op, a changed mnemonic, or a
changed reference trace label must update this page, the Rust `OpKind` table,
the independent parser/semantics, and the sync test in the same PR.
