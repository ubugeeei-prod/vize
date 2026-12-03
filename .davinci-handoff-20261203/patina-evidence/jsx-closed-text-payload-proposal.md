# Opaque JSX text payload transport over exact 255c

Source-only API proposal. The name/value kernel ece7 and every qualification ref remain immutable. No adapter or reserved JSX file has been edited. References below bind JSX source255c9d271fbd990ca32bb4776f7d81014a5a28ec, and the independently executed kernel0ac plus isolated name-role ece7.

## Preserve the existing public ordinary result

Do not add a complete bit or optional ledger to public mutable JsxL2Root or LoweredRoot. Do not reconstruct a certificate in JsxL2Root::from_component. Existing LoweredRoot/LowerOutput/SyntaxLowerOutput compatibility behavior stays explicit; converting a closed output into any of these mutable artifacts drops all text proof.

Factor finder metadata into a private RootCommon containing precisely the current non-L2 fields: legacy Relief RootNode, vdom_value_children, mode, component_name, component_setup, scoped_css and scoped_style_exprs. RootCommon carries no semantic text, source completeness, op_count or private L2 root. It owns the existing fields once and introduces no extra ordinary vector or allocation.

Change the crate-private RootProjection seam to carry its concrete associated L2 payload throughout lowering/finder/seal:

```rust
trait RootProjection<'a> {
    type Facts;
    type Payload;
    type Error;
    type Root;
    fn lower(/* existing genuine source inputs */)
        -> (Result<Self::Payload, Self::Error>, Self::Facts);
    fn project(/* existing compatibility projection inputs */)
        -> (Result<Self::Payload, Self::Error>, Self::Facts);
    fn observe_admitted(lowerer: &mut Lowerer<'a, '_, '_>, payload: &Self::Payload);
    fn seal(common: RootCommon<'a>, payload: Result<Self::Payload, Self::Error>,
            source: &'a str, facts: Self::Facts) -> Self::Root;
    // Existing uses_canonical_vdom stays a read-only scheduling observation.
}
```

PlainRoots and SyntaxRoots use Payload=JsxL2Root and Error=L2Refusal and assemble exactly the existing public LoweredRoot at seal. Their actual accept_render_expression_syntax call remains in the same root-discovery position through observe_admitted. This hook observes existing scheduling metadata; it grants no text/source authority. No generic P, provenance parameter or arbitrary Facts value can mint complete text.

A distinct private TextRoots uses Payload=SourceTextComponent and a typed SourceTextError (numeric/construction/unsupported remain distinct) from the real L1-to-L2 source producer, and Root=RetainedTextRoot{common, payload}. That payload owns the opaque CompleteTextTemplate intact. Its node count comes from the actual immutable template, never a second mutable count in RootCommon. TextRoots::project must explicitly return typed unavailable for an uncertified Relief projection until that actual producer is implemented; it must never create identity text from unknown JSX entity bytes or restore custody from Parts. This is a new opt-in path, not a default-path fallback or new refusal in existing public routes.

## Closed lower payload and genuine producer

SourceTextComponent lives in L1-to-L2 as a private owning wrapper around neutral L2 CompleteTextTemplate plus independent genuine source/factory receipts and necessary component execution metadata. There is no public new(CompleteTextTemplate), from_component, from_parts, mutable template borrow, or finish(arbitrary root) constructor. The wrapper exposes immutable template/text views to upper layers; L3 imports only the neutral L2 view, never this lower wrapper.

Its only producer entry consumes the genuine source factory's retained JSX root/cursor and builds through SemanticBuilder/typed semantic child scopes. The producer must reuse existing policy bodies through a private construction abstraction, not build raw IR and then validate/seal it. Associated prepared-header types keep the compatibility Vec route separate from PreparedTextAttributes. The original attribute cursor and semantic code units remain paired until the successful actual close callback observes that exact final header/slot allocation. A pre-close ConstructionBody provenance record or a post-hoc NodeId/span match cannot attach authority.

Quote cooking runs once on the output-arena-owned raw quoted value that ordinary lowering already retains. Ordinary flagged JS StringLiteral metadata uses the separate literal adapter. Synthetic metadata explicitly asserts identity. NumericEntityRange is mapped using the genuine quoted-value source start to an exact source diagnostic, retaining original literal/byte offsets. That start must point to the actual raw quoted byte sequence: if any retained payload was normalized, the producer carries a checked coordinate witness rather than assuming span arithmetic or asking an upper AST repair to recover it; no generic unsupported conversion, lossy surrogate substitution, panic, or second entity pass.

Every accepted control region, binding/model/outlet/header and source text role must use its closed construction scope before production selection. Unimplemented roles remain explicitly unavailable. A narrow opt-in prototype may expose typed unavailability, but it cannot supply native/full-source completion or switch the ordinary route.

## Mandatory preparation and both bridges

The complete lower context owns SourceTextComponent/CompleteTextTemplate throughout legalizations and preparation. Root/scopes/features/expression tables are immutable borrowed views. Diagnostics, consumed-expression bookkeeping and generated provenance use separate mutable channels. Current vslot/vmodel/filter/id legalizations may rewrite headers, bindings and wrappers; they are not globally read-only. Only source-proven header-preserving bodies can be factored onto that read-only input and separate mutable channels. Every real rewrite must either legalize before actual close or publish an explicit closed successor/receipt transfer for its changed allocations and slots. No saved-row reattachment after mutable Parts is permitted.

Original frontend Scoping-based runtime alias reservation stays before retained host rewrites, in its current discovery position; it is not reconstructed from CompleteTextTemplate, generic P or source text afterward. The ordinary const-false import path must remain uninitialized.

The classic try_emit_l2_vdom_collecting bridge and RenderExpr emit bridge consume/borrow the same RetainedTextRoot payload. Neither may call L2TemplateParts::new(payload.source,payload.root), unpack the complete owner, or reattach saved rows. Their existing raw entry stays compatibility. New complete preparation takes an immutable neutral root/text borrow and genuine count from the retained owner.

Thread the rooted semantic name/value view BEFORE BOTH L3 paths: standalone build_static_owner_decisions(_observed), and resident/grouped template query/static composition. PreparedDom then retains that exact original Region pointer/count plus the immutable owner borrow. Adding text only at emission is too late for special-name/hoist decisions. No duplicate root/template-to-Parts split inside P is allowed.

## Review and admission boundaries

First review the associated-payload/RootCommon refactor with both existing producers retaining byte-identical body/fixture semantics. Then implement and review the real closed source factory and all operation roles, followed by mandatory-transform adapters and both bridge consumers. Source/API tests must cover private construction, mutable conversion, wrong root/count, genuine identity/UTF16 names/values, typed numeric errors and retained-reference refusal. Runtime normal output, all existing source oracles, actual DOM+SSR code-unit/render packets and final shipping-profile wall/RSS/alloc/Ir checks remain required. A shape-only refactor, generic observer or name kernel alone earns none of those claims.
