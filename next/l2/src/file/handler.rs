//! Original handler custody sealed with its actual attached File node.

use super::{BindingRef, L2Ir, ScopeId};
use crate::lang::js::{NativeHandlerInput, RejectedNativeHandlerInput};
use crate::op::{HandlerId, OnHandlerRef, OnOp};
use crate::resolution::{HandlerResolution, ResolutionError};
use alloc::boxed::Box;
use vize_ir_l1::markup::AttributeHandlerFailure;

pub(crate) struct HandlerRecord<'a> {
    pub original: core::ptr::NonNull<OnOp<'a>>,
    pub scope: ScopeId,
    pub resolution: HandlerResolution<'a>,
}

pub(crate) struct PendingHandler<'a> {
    pub input: Option<NativeHandlerInput<'a>>,
    pub resolution: Option<HandlerResolution<'a>>,
    pub scope: ScopeId,
    pub span: vize_shared_lib::Span,
}

/// Complete original observations remain readable after a header refusal.
#[derive(Debug)]
pub enum RejectedL2IrHandler<'a> {
    Observation(AttributeHandlerFailure<'a>),
    Syntax(Box<RejectedNativeHandlerInput<'a>>),
    Resolution {
        input: Box<NativeHandlerInput<'a>>,
        error: ResolutionError,
    },
}

/// A short query borrow retains the actual File; an equal node ID is insufficient.
/// ```compile_fail
/// use vize_ir_l2::file::{L2Ir, L2IrHandler};
/// use vize_ir_l2::op::HandlerId;
/// fn forge<'f,'a>(l2ir: &'f L2Ir<'a>, id: HandlerId) {
///     let _ = L2IrHandler { l2ir, id };
/// }
/// ```
#[derive(Clone, Copy)]
pub struct L2IrHandler<'f, 'a> {
    l2ir: &'f L2Ir<'a>,
    id: HandlerId,
}

impl<'a> L2Ir<'a> {
    /// Numeric file-local lookup only; use `handler_for` to join an actual On.
    #[must_use]
    pub fn handler(&self, id: HandlerId) -> Option<L2IrHandler<'_, 'a>> {
        self.facts.handlers.get(id.node())?;
        Some(L2IrHandler { l2ir: self, id })
    }
    /// Join the exact checked attached On allocation with this actual File.
    /// Equal IDs, spans, fields or an On copied from another File do not join.
    #[must_use]
    pub fn handler_for(&self, on: &OnOp<'a>) -> Option<L2IrHandler<'_, 'a>> {
        let id = on.handler.and_then(OnHandlerRef::body)?;
        let handler = self.handler(id)?;
        handler.accepts_on(on).then_some(handler)
    }
    #[must_use]
    pub fn rejected_handlers(&self) -> &[RejectedL2IrHandler<'a>] {
        &self.facts.rejected_handlers
    }
    /// Original observations parked before a fallible header/handler walk.
    /// Their presence grants no attached node or native completion.
    pub fn unattached_handlers(&self) -> impl Iterator<Item = &NativeHandlerInput<'a>> {
        self.facts.pending_handlers.iter().filter_map(|handler| {
            handler
                .input
                .as_ref()
                .or_else(|| handler.resolution.as_ref().map(HandlerResolution::input))
        })
    }
}

impl<'f, 'a> L2IrHandler<'f, 'a> {
    #[must_use]
    pub fn accepts_on(self, on: &OnOp<'a>) -> bool {
        self.l2ir
            .facts
            .handlers
            .get(self.id.node())
            .is_some_and(|record| core::ptr::eq(record.original.as_ptr(), on))
    }
    #[must_use]
    pub const fn l2ir(self) -> &'f L2Ir<'a> {
        self.l2ir
    }
    #[must_use]
    pub const fn id(self) -> HandlerId {
        self.id
    }
    #[must_use]
    pub fn resolution(self) -> Option<&'f HandlerResolution<'a>> {
        Some(&self.l2ir.facts.handlers.get(self.id.node())?.resolution)
    }
    #[must_use]
    pub fn scope(self) -> Option<ScopeId> {
        Some(self.l2ir.facts.handlers.get(self.id.node())?.scope)
    }
    #[must_use]
    pub fn accepts(self, binding: BindingRef<'_, '_>) -> bool {
        core::ptr::eq(self.l2ir, binding.l2ir())
    }
    #[must_use]
    pub fn same_owner(self, other: L2IrHandler<'_, '_>) -> bool {
        core::ptr::eq(self.l2ir, other.l2ir)
    }
}
