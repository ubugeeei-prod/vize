//! Whole original For custody joined during the existing canonical Enter event.

use super::vue::VueRenderRead;
use vize_ir_l2::{
    file::{BindingRef, L2IrForHead},
    op::OriginalForOp,
    resolution::ForResolution,
    scope::ScopeAnalysis,
};

/// An authentic same-File/allocation receipt with bounded original setup reads,
/// without loop runtime eligibility. All original observations remain normally owned
/// by the borrowed File; no AST, parameter or source copy is stored here.
///
/// Caller-written combinations cannot mint this receipt:
/// ```compile_fail
/// use vize_ir_l2::{file::{BindingRef, L2IrForHead}, op::OriginalForOp, resolution::ForResolution};
/// use vize_ir_l3::decision::dom::DomL2IrForHead;
/// fn forge<'f, 'a>(head: L2IrForHead<'f, 'a>, original: &'f OriginalForOp<'a>,
///     resolution: &'f ForResolution<'a>, collection: BindingRef<'f, 'a>,
///     scope: &'f vize_ir_l2::scope::ScopeAnalysis) {
///     let _ = DomL2IrForHead { head, original, resolution, collection, scope, read: None };
/// }
/// ```
/// ```compile_fail
/// use vize_ir_l3::decision::dom::DomL2IrForHead;
/// fn duplicate(row: DomL2IrForHead<'_, '_>) { let _ = row.clone(); }
/// ```
/// The actual owner must remain live:
/// ```compile_fail
/// use vize_ir_l2::{file::L2Ir, op::Op};
/// use vize_ir_l3::decision::build_dom_file_decisions;
/// fn discard(l2ir: L2Ir<'_>) {
///     let analysis = build_dom_file_decisions(&l2ir).unwrap();
///     let Op::OriginalFor(original) = &l2ir.artifact().root().ops[0] else { return };
///     let row = analysis.dom().unwrap().file_for_head(original.id().node()).unwrap();
///     drop(l2ir);
///     let _ = row.resolution();
/// }
/// ```
pub struct DomL2IrForHead<'owner, 'arena> {
    pub(in crate::decision::dom) head: L2IrForHead<'owner, 'arena>,
    pub(in crate::decision::dom) original: &'owner OriginalForOp<'arena>,
    pub(in crate::decision::dom) resolution: &'owner ForResolution<'arena>,
    pub(in crate::decision::dom) collection: BindingRef<'owner, 'arena>,
    pub(in crate::decision::dom) scope: &'owner ScopeAnalysis,
    pub(in crate::decision::dom) read: Option<VueRenderRead<'owner, 'arena>>,
}

impl core::fmt::Debug for DomL2IrForHead<'_, '_> {
    fn fmt(&self, formatter: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        formatter
            .debug_struct("DomL2IrForHead")
            .field("node", &self.head.id().node())
            .field("scope", &self.head.scope())
            .finish_non_exhaustive()
    }
}

impl<'owner, 'arena> DomL2IrForHead<'owner, 'arena> {
    #[must_use]
    pub const fn head(&self) -> L2IrForHead<'owner, 'arena> {
        self.head
    }
    #[must_use]
    pub const fn original(&self) -> &'owner OriginalForOp<'arena> {
        self.original
    }
    #[must_use]
    pub const fn resolution(&self) -> &'owner ForResolution<'arena> {
        self.resolution
    }
    /// The enclosing collection binding may be a genuine parent template alias.
    /// Its identity supplies no Vue runtime spelling or loop target policy.
    #[must_use]
    pub const fn collection(&self) -> BindingRef<'owner, 'arena> {
        self.collection
    }
    /// The same File's canonical authored bindings, joined to the retained
    /// original declarations. No copied table or numeric scope cast is used.
    #[must_use]
    pub const fn scope_facts(&self) -> &'owner ScopeAnalysis {
        self.scope
    }
    /// The actual setup collection occurrence and its sealed native access kind.
    /// Parent-template aliases retain custody but have no setup read policy.
    /// A positive read alone grants no loop target or executable output.
    #[must_use]
    pub fn collection_read(&self) -> Option<&VueRenderRead<'owner, 'arena>> {
        self.read.as_ref()
    }
    #[must_use]
    pub fn accepts_original(&self, original: &OriginalForOp<'arena>) -> bool {
        core::ptr::eq(self.original, original)
            && self.head.accepts(original)
            && self
                .head
                .scope_facts()
                .is_some_and(|scope| core::ptr::eq(scope, self.scope))
    }
}
