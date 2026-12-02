//! Checked construction seals the native tree during its producer's own walk.

use alloc::vec::Vec;
use vize_l0::{Allocator, Box, Span, id::NodeId};

use super::{L2Template, L2TemplateError, L2TemplateParts, OpFamily, RejectedL2Template, check};
use crate::expr::ExprRef;
use crate::op::{Attribute, BindingOp, CommentOp, InterpolationOp, Namespace, Op, Region};
use crate::provenance::ProvenanceRecord;
use crate::walk::PageWalk;

struct Frame<'a> {
    id: NodeId,
    owner: Owner<'a>,
    span: Span,
    bindings: vize_l0::Vec<'a, BindingOp<'a>>,
    children_started: bool,
    ops: vize_l0::Vec<'a, Op<'a>>,
}

enum Owner<'a> {
    NativeIf(&'a crate::expr::JsExpr<'a>),
    OriginalFor(crate::op::OriginalForId),
    Element {
        tag: &'a str,
        namespace: Namespace,
        attributes: vize_l0::Vec<'a, Attribute<'a>>,
    },
    Component {
        callee: crate::op::ComponentCallee<'a>,
        attributes: vize_l0::Vec<'a, Attribute<'a>>,
    },
    NativeIfElse {
        condition: &'a crate::expr::JsExpr<'a>,
        first: Region<'a>,
        first_span: Span,
        else_span: Span,
    },
    Conditional {
        branches: vize_l0::Vec<'a, crate::op::IfBranch<'a>>,
    },
    Branch {
        condition: Option<ExprRef<'a>>,
    },
    HostFor {
        binding: crate::op::ForBinding<'a>,
        host: crate::op::HostFor<'a>,
        body: Option<Region<'a>>,
    },
    HostRegion,
    /// An array callback loop, whose children are its region.
    CallbackFor {
        binding: crate::op::ForBinding<'a>,
    },
    /// `left && <region>`, whose children are its region.
    And {
        left: ExprRef<'a>,
    },
    RenderExpr {
        expression: ExprRef<'a>,
        regions: vize_l0::Vec<'a, crate::op::RenderExprRegion<'a>>,
    },
    RenderRegion,
}

impl Owner<'_> {
    /// Iterations and conditional owners never hold attached bindings.
    fn accepts_bindings(&self) -> bool {
        !matches!(
            self,
            Self::OriginalFor(_)
                | Self::Conditional { .. }
                | Self::Branch { .. }
                | Self::HostFor { .. }
                | Self::HostRegion
                | Self::CallbackFor { .. }
                | Self::And { .. }
                | Self::RenderExpr { .. }
                | Self::RenderRegion
        )
    }
}

mod and;
mod binding;
mod callback_for;
mod callee;
pub use callback_for::CallbackForHead;
mod close;
mod conditional;
pub use conditional::BranchBuilder;
mod element;
pub(crate) use element::ElementAllocation;
mod factory;
mod host_for;
pub use host_for::{HostForBuilder, HostForHead};
mod native_if;
mod original_for;
mod region;
mod render_expr;
pub use render_expr::RenderExprBuilder;
mod text;
pub use factory::{ComponentBody, ComponentFactory};
pub use region::RegionBuilder;
pub(crate) use text::TextAllocation;

/// A restricted canonical producer, with no arbitrary region or table insertion.
///
/// It supports ordinary elements/components and text, comments,
/// retained-expression interpolations and JSX-style child values, static
/// named bindings and object spreads, and conditionals whose branches are
/// checked in authored order.
/// Attached bindings must precede children. Every constructor checks
/// ownership and mints its page id before descending into children. Scope and
/// control-flow factories require their own checked contracts before extension.
/// `finish` directly seals this accounting; it never walks or reparses the tree.
pub struct Builder<'a> {
    allocator: &'a Allocator,
    parts: L2TemplateParts<'a>,
    frames: Vec<Frame<'a>>,
    walk: PageWalk,
}

impl<'a> Builder<'a> {
    /// Borrow the root factory scope without exposing owned construction state.
    pub fn region(&mut self) -> RegionBuilder<'_, 'a> {
        RegionBuilder { builder: self }
    }

    pub fn new(allocator: &'a Allocator, source: &'a str) -> Result<Self, L2TemplateError> {
        u32::try_from(source.len()).map_err(|_| L2TemplateError::SourceLimit)?;
        Ok(Self {
            allocator,
            parts: L2TemplateParts::new(
                source,
                Region {
                    ops: vize_l0::Vec::new_in(&allocator),
                },
            ),
            frames: Vec::new(),
            walk: PageWalk::new(),
        })
    }

    pub fn comment(&mut self, content: &'a str, span: Span) -> Result<NodeId, L2TemplateError> {
        let id = self.prepare(span)?;
        self.mint();
        self.push(Op::Comment(Box::new_in(
            CommentOp { content, span },
            &self.allocator,
        )));
        Ok(id)
    }

    pub fn interpolation(
        &mut self,
        expression: ExprRef<'a>,
        span: Span,
    ) -> Result<NodeId, L2TemplateError> {
        let id = self.prepare(span)?;
        check::expression(self.parts.source, id, expression, span)?;
        self.mint();
        self.push(Op::Interpolation(Box::new_in(
            InterpolationOp {
                expression,
                raw_html: false,
                span,
            },
            &self.allocator,
        )));
        Ok(id)
    }

    /// A JSX-style child value: text, a node or a list, never display text.
    pub fn child_value(
        &mut self,
        expression: ExprRef<'a>,
        span: Span,
    ) -> Result<NodeId, L2TemplateError> {
        let id = self.prepare(span)?;
        check::expression(self.parts.source, id, expression, span)?;
        self.mint();
        // Raw child values need complete child patching on every target.
        self.parts.features = self.parts.features.observing(OpFamily::ChildValue);
        self.push(Op::ChildValue(Box::new_in(
            InterpolationOp {
                expression,
                raw_html: false,
                span,
            },
            &self.allocator,
        )));
        Ok(id)
    }

    /// Create one native owner, then build children in its restricted context.
    /// The closure sees the owner id so provenance can preserve decision order.
    pub fn element(
        &mut self,
        tag: &'a str,
        namespace: Namespace,
        attributes: vize_l0::Vec<'a, Attribute<'a>>,
        span: Span,
        children: impl FnOnce(&mut RegionBuilder<'_, 'a>, NodeId),
    ) -> Result<NodeId, L2TemplateError> {
        let id = self.prepare_owner(&attributes, span)?;
        self.children(
            Owner::Element {
                tag,
                namespace,
                attributes,
            },
            span,
            id,
            children,
        )?;
        Ok(id)
    }

    /// Failed decisions have no node and still retain source and authored order.
    pub fn record(&mut self, record: ProvenanceRecord) -> Result<(), L2TemplateError> {
        check::span(self.parts.source, record.node, record.span)?;
        if let Some(node) = record.node
            && node.index() >= self.walk.minted()
        {
            return Err(L2TemplateError::DanglingProvenance {
                record: self.parts.provenance.len(),
                node,
            });
        }
        self.parts.provenance.push(record);
        Ok(())
    }

    /// Seal only factory-created nodes. There is no validation/counting walk.
    pub fn finish(mut self) -> Result<L2Template<'a>, RejectedL2Template<'a>> {
        if let Some(node) = self.frames.last().map(|frame| frame.id) {
            // After a caught callback unwind, retain every partial child and
            // pending owner. Closing only pending frames is not a tree walk.
            while let Some(frame) = self.frames.pop() {
                let _ = self.close(frame);
            }
            return Err(RejectedL2Template {
                error: L2TemplateError::UnfinishedOwner { node },
                parts: alloc::boxed::Box::new(self.parts),
            });
        }
        Ok(L2Template {
            parts: self.parts,
            node_count: self.walk.minted(),
        })
    }

    fn prepare(&self, span: Span) -> Result<NodeId, L2TemplateError> {
        let id = NodeId::from_index(self.walk.minted()).ok_or(L2TemplateError::NodeLimit)?;
        check::owned_span(
            self.parts.source,
            id,
            span,
            self.frames.last().map(|frame| frame.span),
        )?;
        Ok(id)
    }

    fn prepare_owner(
        &self,
        attributes: &[Attribute<'a>],
        span: Span,
    ) -> Result<NodeId, L2TemplateError> {
        let id = self.prepare(span)?;
        for attribute in attributes {
            check::owned_span(self.parts.source, id, attribute.span, Some(span))?;
        }
        Ok(id)
    }

    fn mint(&mut self) {
        // prepare checked this exact next index; no mutation occurs between them.
        if let Some(frame) = self.frames.last_mut() {
            frame.children_started = true;
        }
        let _ = self.walk.mint();
    }

    fn children(
        &mut self,
        owner: Owner<'a>,
        span: Span,
        id: NodeId,
        children: impl FnOnce(&mut RegionBuilder<'_, 'a>, NodeId),
    ) -> Result<close::ClosedFrame<'a>, L2TemplateError> {
        self.mint();
        if let Owner::Component { callee, .. } = &owner
            && callee.direct_value().is_some()
        {
            self.walk
                .mint_attached()
                .ok_or(L2TemplateError::NodeLimit)?;
        }
        self.frames.push(Frame {
            id,
            owner,
            span,
            bindings: vize_l0::Vec::new_in(&self.allocator),
            children_started: false,
            ops: vize_l0::Vec::new_in(&self.allocator),
        });
        children(&mut RegionBuilder { builder: self }, id);
        // A callback can catch a nested owner's unwind. Do not close that
        // pending nested frame or report this outer owner as complete.
        let pending = self.frames.last().map(|frame| frame.id);
        if pending != Some(id) {
            return Err(L2TemplateError::UnfinishedOwner {
                node: pending.unwrap_or(id),
            });
        }
        if let Some(frame) = self.frames.last()
            && let Owner::Component {
                callee: crate::op::ComponentCallee::FrameworkSelection(selection),
                attributes,
            } = &frame.owner
        {
            selection
                .validate(attributes, &frame.bindings)
                .map_err(|reason| L2TemplateError::InvalidComponentCallee { node: id, reason })?;
        }
        let frame = self
            .frames
            .pop()
            .ok_or(L2TemplateError::UnfinishedOwner { node: id })?;
        Ok(self.close(frame))
    }

    fn push(&mut self, op: Op<'a>) {
        match self.frames.last_mut() {
            Some(frame) => frame.ops.push(op),
            None => self.parts.root.ops.push(op),
        }
    }
}

#[cfg(test)]
mod tests;

#[cfg(feature = "lexical-arrow-initializers")]
impl Builder<'_> {
    pub(crate) fn reserve_template_storage(&mut self, roots: usize, expressions: usize) {
        self.parts.root.ops.reserve(roots);
        self.parts.provenance.reserve_exact(roots + expressions);
    }
}
