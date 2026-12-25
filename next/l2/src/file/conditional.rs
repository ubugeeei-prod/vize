//! Whole original conditional inputs, attached only at their actual If factory.

use super::{L2Ir, RejectedL2Ir, ScopeId};
use crate::lang::js::{NativeConditionalInput, NativeTemplateIssueKind};
use crate::{
    op::{ElementOp, IfOp},
    resolution::BindingId,
};
use vize_ir_l1::markup::{AttributeElse, AttributeExpressionFailure};
use vize_shared_lib::id::NodeId;

#[derive(Default)]
pub(crate) struct ConditionalStorage<'a> {
    rows: alloc::vec::Vec<NativeL2IrConditional<'a>>,
    failures: alloc::vec::Vec<AttributeExpressionFailure<'a>>,
}

impl<'a> super::build::L2Script<'a> {
    pub(crate) fn native_conditionals(&self) -> &[NativeL2IrConditional<'a>] {
        self.conditional_storage
            .as_deref()
            .map_or(&[], |storage| storage.rows.as_slice())
    }
    pub(crate) fn native_conditionals_mut(
        &mut self,
    ) -> &mut alloc::vec::Vec<NativeL2IrConditional<'a>> {
        &mut self
            .conditional_storage
            .get_or_insert_with(|| alloc::boxed::Box::new(ConditionalStorage::default()))
            .rows
    }
    pub(crate) fn native_conditional_failures(&self) -> &[AttributeExpressionFailure<'a>] {
        self.conditional_storage
            .as_deref()
            .map_or(&[], |storage| storage.failures.as_slice())
    }
    pub(crate) fn native_conditional_failures_mut(
        &mut self,
    ) -> &mut alloc::vec::Vec<AttributeExpressionFailure<'a>> {
        &mut self
            .conditional_storage
            .get_or_insert_with(|| alloc::boxed::Box::new(ConditionalStorage::default()))
            .failures
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NativeL2IrConditionalState {
    Pending,
    Admitted(NodeId),
    Refused(NativeTemplateIssueKind),
}

pub struct NativeL2IrConditional<'a> {
    pub(crate) input: NativeConditionalInput<'a>,
    pub(crate) state: NativeL2IrConditionalState,
    pub(crate) scope: ScopeId,
    pub(crate) binding: Option<BindingId>,
    pub(crate) original: Option<core::ptr::NonNull<IfOp<'a>>>,
    pub(crate) otherwise: Option<alloc::boxed::Box<NativeConditionalElseInput<'a>>>,
}

/// The original valueless Else and its actual normally closed Element body.
/// Its presence alone grants no completed File or conditional authority.
pub struct NativeConditionalElseInput<'a> {
    pub(crate) operand: AttributeElse<'a>,
    pub(crate) body: Option<(NodeId, core::ptr::NonNull<ElementOp<'a>>)>,
}

impl<'a> NativeConditionalElseInput<'a> {
    #[must_use]
    pub const fn operand(&self) -> &AttributeElse<'a> {
        &self.operand
    }

    #[must_use]
    pub fn body_node(&self) -> Option<NodeId> {
        self.body.map(|(node, _)| node)
    }

    #[must_use]
    pub fn accepts_body(&self, node: NodeId, original: &ElementOp<'a>) -> bool {
        self.body.is_some_and(|(actual, pointer)| {
            actual == node && core::ptr::eq(pointer.as_ptr(), original)
        })
    }
}

impl<'a> NativeL2IrConditional<'a> {
    #[must_use]
    pub const fn input(&self) -> &NativeConditionalInput<'a> {
        &self.input
    }
    #[must_use]
    pub const fn state(&self) -> NativeL2IrConditionalState {
        self.state
    }
    #[must_use]
    pub const fn scope(&self) -> ScopeId {
        self.scope
    }
    #[must_use]
    pub const fn binding(&self) -> Option<BindingId> {
        self.binding
    }
    #[must_use]
    pub fn else_input(&self) -> Option<&NativeConditionalElseInput<'a>> {
        self.otherwise.as_deref()
    }
    #[must_use]
    pub fn accepts(&self, original: &IfOp<'a>) -> bool {
        matches!(self.state, NativeL2IrConditionalState::Admitted(_))
            && self
                .original
                .is_some_and(|pointer| core::ptr::eq(pointer.as_ptr(), original))
    }
}

impl<'a> L2Ir<'a> {
    #[must_use]
    pub fn native_conditionals(&self) -> &[NativeL2IrConditional<'a>] {
        self.facts.native_conditionals()
    }
    #[must_use]
    pub fn native_conditional_failures(&self) -> &[AttributeExpressionFailure<'a>] {
        self.facts.native_conditional_failures()
    }
    #[must_use]
    pub fn native_conditional(&self, node: NodeId) -> Option<&NativeL2IrConditional<'a>> {
        if !self.is_complete() {
            return None;
        }
        let [record] = self.facts.native_conditionals() else {
            return None;
        };
        matches!(record.state(), NativeL2IrConditionalState::Admitted(actual) if actual == node)
            .then_some(record)
    }
}

impl<'a> RejectedL2Ir<'a> {
    #[must_use]
    pub fn native_conditionals(&self) -> &[NativeL2IrConditional<'a>] {
        self.facts.native_conditionals()
    }
    #[must_use]
    pub fn native_conditional_failures(&self) -> &[AttributeExpressionFailure<'a>] {
        self.facts.native_conditional_failures()
    }
}
