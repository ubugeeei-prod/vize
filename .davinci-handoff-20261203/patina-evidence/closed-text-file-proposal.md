Closed text File producer: actual-owning API checkpoint, source-only proposal

Basis: exact kernel0ac919354085e686c71c6c08a63b145704e8ad24 plus isolated name-role successor ece7a7e8b0954e5c46c127fa0b17594012e37901. Existing kernel/source receipts and all ordinary layouts remain separate. This document requests review of the broader owning seam; it is not implemented or qualified.

Actual source chain

L2 lang/js/file.rs::L2IrProducer::template_region opens L2IrBuilder.canonical.region() and the same builder.facts. file/region.rs::RootRegion holds those actual borrows; file/region/child.rs::{element_body,component_body} calls actual Builder::children/close. file/build.rs::L2IrBuilder::finish consumes that canonical Builder and those facts into L2Ir. Existing TemplateWalkRegion only arms/completes interruption state; it does not own a separate SemanticBuilder. L1→L2 native_file/template.rs keeps PendingNativeComponent, enters the same Vue file region and consumes its separate whole-driver normal-end authority there.

Accordingly, attaching a fresh semantic ledger after ordinary File finish or reconstructing a finished ComponentDef/Parts cannot establish semantic coverage. Returning an ordinary TemplateRegion from the text producer would also bypass all identity headers.

Chosen additive owning surface

1. Add an opt-in L2 lang/js/file/text.rs::TextIrProducer. Its private fields own SemanticBuilder (the actual canonical Builder+ledger from construction), the same L2Script facts, source and optional lexical-arrow policy. It has no Deref/DerefMut to L2IrProducer, TemplateRegion, RegionBuilder or raw Builder. Its sole public constructor creates a fresh semantic builder. No constructor accepts a finished L2Ir/L2Template/ComponentDef/Parts or supplied count.

2. Factor the existing admitted Program walk into a private helper taking source, &mut L2Script, original checked ProgramInput, scope and observer. The ordinary producer calls the same helper with unchanged cadence and default storage. The text producer calls it with its own facts. The helper cannot mint template operations or semantic completeness. Existing ordinary producer/builder/ClosedFrame/Attribute fields remain unchanged; full old-row/source-body and eventual layout/codegen checks apply to this refactoring.

3. TextIrProducer::template_region returns a new restricted TextTemplateRegion, never an ordinary region. It holds a semantic construction borrow and the same file-facts/scope/policy borrows. The text region and concrete child expose only prepared-header factories and genuine expression/handler resolution. They do not implement the ordinary raw-Vec ComponentFactory trait. PreparedTextAttributes must cover every boolean/text slot, including unchanged identity names/values. The successful actual close then binds rows to the final Attribute allocation; poisoned/ignored errors or caught unwinds refuse publication. Original source-cursor receipt remains a separate upper object throughout the callback.

4. TextIrProducer::finish consumes its own semantic builder, obtaining genuine CompleteTextTemplate; only a private L2 consuming operation may transfer that already closed artifact+ledger together with the same producer's file facts into CompleteTextFile. This operation takes a CompleteTextTemplate and crate-private facts, never arbitrary finished L2Ir. CompleteTextFile privately owns an L2Ir and the moved ledger. It exposes only:

   pub fn file(&self) -> &L2Ir<'a>
   pub fn view(&self) -> CompleteTextView<'_, 'a>
   pub fn into_ordinary(self) -> L2Ir<'a> // destroys every semantic row/proof

   There is no from_file, seal, replace, mutable accessor, extraction callback or Parts reattachment. CompleteTextView is minted from the actual immutable self.file.artifact().root(), actual slot storage and private ledger for one borrow lifetime. Moving CompleteTextFile before borrowing is harmless; no stack-address brand. Root/count come from the same canonical finish. Native/template/File issues are preserved and remain independently gating.

5. Share only a private rooted-view constructor between CompleteTextTemplate and CompleteTextFile. It accepts an internal already closed owner borrow, not public raw Region+rows. Public text/name capabilities remain nonconstructible and actual-slot checked. Ordinary L2Ir has no semantic view, and into_ordinary loses all rows; raw/mutable/foreign/equal/clone paths cannot resurrect authority. Identity absence remains meaningful only behind the rooted private owner.

Genuine L1→L2 source factory seam

native/construction.rs::ConstructionFactory needs an associated prepared Header, forwarded through ConstructionBody, VueNative/NativeChild and source-owning native/pending/vue.rs. Ordinary Diagnostic uses its historical raw header representation and behavior. The opt-in text factory creates a prepared semantic header from actual original observations while retaining their original parse cursor until the successful actual close callback. Its name/value semantics come from the producer grammar (HTML observations already cooked where appropriate; JSX quoted cooker and ordinary JS flagged-literal adapter are distinct). UTF16 units remain exact; numeric-range error positions require actual raw-quoted coordinate witnesses. No input-kind/RuntimeClass inference, entity heuristic, span/NodeId-only association or source completeness from a generic SemanticBuilder callback.

The header policy may select/remove/transform a framework `is` slot, slot names, model arguments or synthetic wrappers. Those actions must have explicit prepared field roles tied to actual final slots/fields; raw Vec mutation cannot retain certification. Unsupported projected roles stay unavailable on the new opt-in route and keep the historical accepted ordinary route. No projected channel becomes available because an element header closed.

Upper transport and adoption obligations

- Both JSX bridges must retain the same private payload/owner through associated RootProjection Payload/Error and RootCommon; never convert to Parts and re-seal. The latest actual producer dispatches are the additive native_client_vdom imports in70bfeba225bca2c21b272f4d7dcb8d6595e07278; they confer no semantic proof.
- Existing vslot/vmodel/filter/ID normalization can mutate headers/bindings/wrappers. Legalize before semantic close or implement explicit closed successor transfer for actual changed allocations; no generic transformation callback restoring proof.
- Neutral rooted names/values enter before BOTH L3 standalone static_owner and resident/grouped template_queries classifiers. PreparedDom borrows the same actual Region/count and retains the opaque owner. Payload/provenance alone confers no text authority; L3 must not depend on L1→L2.
- This proposal does not certify TextOp children, projected key/ref/slot/model fields or complete source admission before their actual producers/control roles are wired and tested.

Required authored source/API controls before any focused campaign

Actual identity and changed name/value slots survive nested close/Vec growth/owner moves; equal foreign slots refuse, empty roots cannot authorize arbitrary attrs. Missing headers/raw factory bypass/private owner forging refuse. Ignored nested errors, interrupted observers and caught driver unwinds cannot finish. Retained rooted view prevents owner move/replacement; release-before-conversion succeeds. into_ordinary preserves raw fields but removes every changed row and ordinary reconstruction has no view. File/script/template issues and original whole-driver interruption remain identical; a closed text root cannot clear them. Both JSX bridges retain the exact root/row payload and every projected unavailable role remains unavailable. Full old ordinary tests/fixtures/semantic packets and default layouts remain unchanged; actual execution/performance qualification is separate.

Backend independent design checkpoint: private CompleteTextFile owning L2Ir+ledger is compatible only under the restricted producer-from-construction rule above, immutable actual-root borrow, consuming proof destruction and separate genuine native guard. No broader source edits, Rust build or adoption are implied by that checkpoint.
