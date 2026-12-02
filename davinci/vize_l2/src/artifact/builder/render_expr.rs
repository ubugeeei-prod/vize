//! Checked construction of lazily evaluated host-expression replacements.

use super::{Builder, Frame, L2TemplateError, Owner, RegionBuilder, check};
use crate::artifact::OpFamily;
use crate::expr::ExprRef;
use crate::op::{Region, RenderExprRegion};
use vize_l0::{Span, id::NodeId};

#[derive(Clone, Copy)]
pub(super) enum RenderExprKind {
    Child,
    SlotProbeOnce,
    DefaultSlotValue,
    SlotObjectProperties,
}

/// The lazy regions of one host expression, in authored order.
pub struct RenderExprBuilder<'s, 'a> {
    builder: &'s mut Builder<'a>,
    node: NodeId,
}

impl<'a> RenderExprBuilder<'_, 'a> {
    /// Replace one maximal JSX root, retaining its own source ownership.
    pub fn region(
        &mut self,
        span: Span,
        children: impl FnOnce(&mut RegionBuilder<'_, 'a>, NodeId),
    ) -> Result<(), L2TemplateError> {
        self.builder.render_region(self.node, span, children)
    }
}

impl<'a> Builder<'a> {
    pub(super) fn render_expr(
        &mut self,
        expression: ExprRef<'a>,
        span: Span,
        regions: impl FnOnce(&mut RenderExprBuilder<'_, 'a>, NodeId),
    ) -> Result<NodeId, L2TemplateError> {
        self.render_host(RenderExprKind::Child, expression, span, regions)
    }

    /// Evaluate one retained host after props; its JSX regions remain lazy.
    pub fn render_slot_probe_once(
        &mut self,
        expression: ExprRef<'a>,
        span: Span,
        regions: impl FnOnce(&mut RenderExprBuilder<'_, 'a>, NodeId),
    ) -> Result<NodeId, L2TemplateError> {
        self.render_host(RenderExprKind::SlotProbeOnce, expression, span, regions)
    }

    /// Preserve the original classic or arrow function as a default slot value.
    pub fn default_slot_value(
        &mut self,
        expression: ExprRef<'a>,
        span: Span,
        regions: impl FnOnce(&mut RenderExprBuilder<'_, 'a>, NodeId),
    ) -> Result<NodeId, L2TemplateError> {
        self.render_host(RenderExprKind::DefaultSlotValue, expression, span, regions)
    }

    /// Preserve an original object property sequence, including accessors.
    pub fn slot_object_properties(
        &mut self,
        expression: ExprRef<'a>,
        span: Span,
        regions: impl FnOnce(&mut RenderExprBuilder<'_, 'a>, NodeId),
    ) -> Result<NodeId, L2TemplateError> {
        self.render_host(
            RenderExprKind::SlotObjectProperties,
            expression,
            span,
            regions,
        )
    }

    fn render_host(
        &mut self,
        kind: RenderExprKind,
        expression: ExprRef<'a>,
        span: Span,
        regions: impl FnOnce(&mut RenderExprBuilder<'_, 'a>, NodeId),
    ) -> Result<NodeId, L2TemplateError> {
        let id = self.prepare(span)?;
        check::expression(self.parts.source, id, expression, span)?;
        self.mint();
        self.frames.push(Frame {
            id,
            owner: Owner::RenderExpr {
                kind,
                expression,
                regions: vize_l0::Vec::new_in(&self.allocator),
            },
            span,
            bindings: vize_l0::Vec::new_in(&self.allocator),
            children_started: false,
            ops: vize_l0::Vec::new_in(&self.allocator),
        });
        let depth = self.frames.len();
        regions(
            &mut RenderExprBuilder {
                builder: self,
                node: id,
            },
            id,
        );
        let Some(frame) = self.frames.last() else {
            return Err(L2TemplateError::UnfinishedOwner { node: id });
        };
        let Owner::RenderExpr {
            expression,
            regions,
            ..
        } = &frame.owner
        else {
            return Err(L2TemplateError::UnfinishedOwner { node: id });
        };
        if self.frames.len() != depth || frame.id != id {
            return Err(L2TemplateError::UnfinishedOwner { node: id });
        }
        let spans = regions.iter().map(|region| region.span);
        match kind {
            RenderExprKind::Child | RenderExprKind::SlotProbeOnce => {
                check::render_expression(self.parts.source, id, *expression, span, spans)?
            }
            RenderExprKind::DefaultSlotValue => check::retained_slot_expression(
                self.parts.source,
                id,
                *expression,
                span,
                spans,
                crate::op::render_expr::RetainedSlotRole::DefaultValue,
            )?,
            RenderExprKind::SlotObjectProperties => check::retained_slot_expression(
                self.parts.source,
                id,
                *expression,
                span,
                spans,
                crate::op::render_expr::RetainedSlotRole::ObjectProperties,
            )?,
        }
        let frame = self
            .frames
            .pop()
            .ok_or(L2TemplateError::UnfinishedOwner { node: id })?;
        self.parts.features = self.parts.features.observing(OpFamily::RenderExpr);
        self.close(frame);
        Ok(id)
    }

    fn render_region(
        &mut self,
        node: NodeId,
        span: Span,
        children: impl FnOnce(&mut RegionBuilder<'_, 'a>, NodeId),
    ) -> Result<(), L2TemplateError> {
        let Some(frame) = self.frames.last() else {
            return Err(L2TemplateError::UnfinishedOwner { node });
        };
        let Owner::RenderExpr {
            expression,
            regions,
            ..
        } = &frame.owner
        else {
            return Err(L2TemplateError::UnfinishedOwner { node });
        };
        if frame.id != node {
            return Err(L2TemplateError::UnfinishedOwner { node });
        }
        check::owned_span(self.parts.source, node, span, Some(expression.span()))?;
        if span.start == span.end
            || regions
                .last()
                .is_some_and(|last| span.start < last.span.end)
        {
            return Err(L2TemplateError::InvalidRenderExpr { node, span });
        }
        self.frames.push(Frame {
            id: node,
            owner: Owner::RenderRegion,
            span,
            bindings: vize_l0::Vec::new_in(&self.allocator),
            children_started: false,
            ops: vize_l0::Vec::new_in(&self.allocator),
        });
        let depth = self.frames.len();
        children(&mut RegionBuilder { builder: self }, node);
        if self.frames.len() != depth
            || !matches!(
                self.frames.last().map(|frame| &frame.owner),
                Some(Owner::RenderRegion)
            )
        {
            return Err(L2TemplateError::UnfinishedOwner { node });
        }
        let frame = self
            .frames
            .pop()
            .ok_or(L2TemplateError::UnfinishedOwner { node })?;
        self.close(frame);
        Ok(())
    }

    pub(super) fn close_render_region(&mut self, region: Region<'a>, span: Span) {
        if let Some(Frame {
            owner: Owner::RenderExpr { regions, .. },
            ..
        }) = self.frames.last_mut()
        {
            regions.push(RenderExprRegion { span, region });
        }
    }
}
