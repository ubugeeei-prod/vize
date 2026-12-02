# Component reference semantics proposal

Status: fixture and API proposal only. The audited source is
`8353b9248b7d7e1093f213a8be3db9985c2233d9`. This change does not alter the
production IR, emitter, analysis, provider, or frozen RenderExpr qualification
packets. It does not establish candidate parity or performance.

## Observed problem

Native JSX currently lowers a lexical or member tag to a `ComponentOp` named
`component` plus an attached synthetic `is` binding. The bound value is still a
retained `ExprRef`, but L4 recognizes it using its name and source coordinates,
then calls `resolveDynamicComponent`. See
[JSX tags](../../../davinci/vize_l1_to_l2/src/framework/vue/jsx/children.rs),
[dynamic callee emission](../../../davinci/vize_l4/src/targets/dom/artifact/builtin.rs),
and [component props](../../../davinci/vize_l4/src/targets/dom/artifact/component/call_props.rs).

Pinned Babel emits `createVNode(Local, ...)` for a lexical tag. This differs from
framework dynamic selection in two observable ways:

- A bound string `"Widget"` remains an element even when the app registers a
  component named `Widget`. Dynamic selection can resolve that registered asset.
- A real authored `is={read()}` prop belongs to the component. The current
  `skip_is` filtering removes every prop with that name, including its evaluation.

These paths predate RenderExpr. This audit does not classify them as new
formerly-equivalent regressions in the frozen RenderExpr slice.

## Independent reference

[The new original packet](../../../tests/_fixtures/differential/jsx/component-reference-value-reference-20261203.json)
contains 11 authored modules and their complete Babel optimize:false output.
Each module runs against separately loaded production and development Vue
entries through initial mount, two reactive updates, and unmount: 88 complete
phase snapshots. It records tag getter and prop/child read order, returned VNode
type and authored props, mounted DOM, and actual warnings. No Vize compiler or
handwritten candidate output is invoked.

The pinned versions are Babel 7.29.0, JSX plugin 2.0.1, and Vue 3.6.0-rc.10.
The exact Vue entries and SHA-256 values are:

| Mode        | Entry                                                 | SHA-256                                                            |
| ----------- | ----------------------------------------------------- | ------------------------------------------------------------------ |
| Production  | `vue/dist/vue.runtime-with-vapor.esm-browser.prod.js` | `4fcba319add798e54d3f74d214b3b6f278d7fd783bb856d9ccd89576e2702530` |
| Development | `vue/dist/vue.runtime-with-vapor.esm-browser.js`      | `e6755d6ba8a8e7d765751f8efe05124bfd9b9a4af95fb362b9d09537e47a9c53` |

The development import banner is retained separately from runtime warnings.
Direct null, false, empty string, undefined, and zero tags produce invalid-VNode
warnings in the development entry. The production entry is silent. Both modes
preserve the authored `is` getter and evaluate a member tag before props.
Assertions use the complete immutable packet, whose SHA-256 is
`3e4aa4909da11811564e3f8dc344a9d1de0f2ef90f9e34e42147ab8b629dbb21`.
Existing reference packets and their pins remain unchanged.

## Proposed neutral contract

Replace `ComponentOp.name` with a required owned callee enum in the sealed L2
artifact. Do not add an optional flag beside the old inference surface:

```text
ComponentReference =
    Asset(name)
  | DirectValue(owned retained ExprRef, checked callee attachment)
  | FrameworkSelection(owned selector, checked selector attachment)
```

`Asset` requests framework asset resolution. `DirectValue` evaluates a retained
value exactly once and passes that value directly as the renderer callee.
`FrameworkSelection` explicitly requests the framework's dynamic-selection
semantics. Only the last form may apply `resolveDynamicComponent` or an equivalent
backend operation. Missing or inconsistent reference facts are checked errors;
consumers must not infer the mode from a name, source span, input kind, provider,
or renderer option.

The enum owns one retained payload and its authored span, separate from ordinary
props. Its attachment identifies the exact component owner and page-order slot.
It is not a prop named `is`. Exhaustive enum matches are required at all producer,
analysis, dump, and emission boundaries. Removing the old name field prevents a
stale reader from silently ignoring an optional reference annotation. A static
dynamic selector also needs its exact owned attribute identity and certified
value; it cannot be selected by searching for its spelling.

The transition must retain the page-order slot currently occupied by a bound
tag's synthetic binding. A dedicated attached operand may replace that slot in
place; deleting it and shifting subsequent node IDs is not acceptable. Existing
dynamic-selector attributes/bindings keep their own identities and attachment
positions even when their payload moves under the callee enum. The L2 builder,
validator, dump/roundtrip, canonical walker, provenance, and every consumer must
agree on the same dense order: owner, attached operands, then children. There is
one owned expression payload, not a separately parsed or copied callee string.

All authored props, including `is`, remain ordinary props. Prop traversal skips
only the exact designated selector/callee operand. Duplicate names, spreads,
computed keys, getters, and their source order must survive unchanged. This is
also required for a lexical function or object component where dynamic asset
resolution happens to return the same value.

The retained tag `ExprRef` must keep its original AST, scope, and source custody.
It must not be converted into a cooked name string. Review any ownership change
with the linter's actual-slot/cooked-owner capability, including the new callee
attachment. A byte-preserving move alone does not establish semantic identity.
Ordinary JS StringLiteral-derived model arguments, modifiers, and static slot
names have a separate identity/UTF-16 boundary: lone surrogates require the
neutral UTF-16 representation. That work is distinct from retained tag
expressions and from quoted JSX decoding; no source-mode heuristic can replace
either contract.

Every `ComponentOp` remains Dynamic. Props retain their independent
static/dynamic classification. A literal callee or a direct-value reference is
not permission to hoist a component or to reinterpret its authored props.

## Evaluation and freeze boundary

For a direct JSX value, evaluate the callee exactly once before evaluating any
authored prop. Preserve the member getter receiver and expression custody.
Evaluate props and spread getters in authored order, then construct/evaluate
the children argument according to its already legalized semantics. Do not
move a tag, getter, child expression, or resolution call out of its host callback.

The callee mode and owned operand must be final after mandatory legalization
and before analysis. The sealed artifact is the sole authority; a caller cannot
attach a parallel certificate or choose a mode later. PreparedDom freezes that
actual legalized Lowered artifact with its analyses. No post-analysis callee
rewrite, source-kind exemption, or static-provider special case is allowed.
The provider's component-emission table read should compose mechanically.

## Separate child policy contract

The pinned plugin's `transformJSXElement` uses the following exact cases with
`optimize:false` and default `enableObjectSlots:true`. These rules apply after
empty JSX children have been removed:

| Child shape                                                              | Component children argument                                                                                                                                    |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| More than one child, or an explicit slots binding                        | A lazy default array closure for meaningful children, followed by explicit slots properties/spread; an external default wins. A slots-only value is forwarded. |
| Sole Identifier                                                          | `_isSlot(id) ? id : { default: () => [id] }`. There is no temporary: the non-slot branch retains later binding reads.                                          |
| Sole authored CallExpression with a source location                      | `_isSlot(tmp = call()) ? tmp : { default: () => [tmp] }`. Evaluate the call once, after props, and capture its result.                                         |
| Sole FunctionExpression or ArrowFunctionExpression                       | `{ default: fn }`; retain the authored function rather than wrapping its return in another array closure.                                                      |
| Sole ObjectExpression                                                    | A newly constructed slots object with the authored object's properties.                                                                                        |
| Sole MemberExpression, SequenceExpression, or other remaining expression | An ordinary deferred default array closure; do not eagerly probe the expression. A generated nested JSX call without an authored location also stays deferred. |

`_isSlot(value)` is exactly a function check, or
`Object.prototype.toString.call(value) === '[object Object]' && !isVNode(value)`.
That probe can itself invoke an authored `Symbol.toStringTag` getter. Disabling
`enableObjectSlots` removes the Identifier/CallExpression probe behavior; a
producer must legalize its selected contract rather than send the option to L4.
This section proposes no change to the existing accepted/refused option surface.

[The separate original child-policy packet](../../../tests/_fixtures/differential/jsx/component-child-policy-reference-20261203.json)
pins seven modules in both runtime modes and four phases: 56 complete snapshots.
Its SHA-256 is
`5f2be60fa18262d494f9cbc578e3cd0470f326351db4ef22c63effafc356f28a`.
It observes function/object forwarding identity, tag/default getters, reads before
`receive`, two raw default invocations, mounted slot updates, and unmount. The
Identifier primitive case changes its lexical binding in `receive` and observes
the new value from the default closure. The SequenceExpression and MemberExpression
cases keep their reads deferred. Existing RenderExpr packets, including the
comma-expression slot case, are unchanged.

This is a separate correctness issue from callee selection. Current L1 syntactic
function/object admission plus L4's always-lazy implicit closure does not encode
the Identifier/CallExpression distinction. A neutral children-argument payload
must distinguish a lazy default region, an authored default function, an owned
slots-object value, an opaque slot probe with an eager captured result, and an
opaque slot probe retaining a late Identifier expression. It must own the
original `ExprRef`/regions and evaluation policy before analysis. L4 must not
reinspect JSX syntax or guess from generic `ChildValue` text. A callee-only
implementation cannot extend admission or claim these additional cases are
complete until their neutral form exists. Preserve every baseline accepted and
equivalent case under the same A/B gate, without worsening any divergence
dimension. An unfinished representation does not authorize new refusals for
valid inputs. Explicit refusal applies only to new unsupported surfaces already
covered by the current admission contract. Existing production remains unchanged
by this proposal.

## Implementation and qualification after review

Root, backend, linter, and IR owners must agree on the operand representation
before production edits. Then add fixture-first producer, seal/validation,
page-ID/provenance, roundtrip, and all-consumer tests. Exercise registered and
unknown strings, falsy values in both runtime modes, member getters, authored
`is`, spread/getter ordering, callback mutations, and nested regions.

Compile these unchanged modules through actual baseline and candidate APIs,
including mapped/unmapped routes. Compare both against the same pinned
reference, retaining old packets and authenticating any necessary exact
successors. Verify explicit dynamic-selection and ordinary asset/template
outputs independently; preserve existing bytes where semantics are unchanged.
Require hosted Rust/JS qualification and optimized A/A plus A/B measurements for
all affected backends before merge. This proposal supplies no such results.
