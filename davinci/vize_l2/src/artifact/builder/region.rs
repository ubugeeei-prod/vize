//! Borrowed factory scope; callers cannot replace or finish its owning builder.

use super::{Builder, L2TemplateError};
use crate::expr::ExprRef;
use crate::op::{Attribute, Namespace};
use crate::provenance::ProvenanceRecord;
use vize_l0::{Span, id::NodeId};

/// A child region with access only to checked node factories and provenance.
pub struct RegionBuilder<'s, 'a> {
    pub(super) builder: &'s mut Builder<'a>,
}

impl<'a> RegionBuilder<'_, 'a> {
    pub(crate) fn allocator(&self) -> &'a vize_l0::Allocator {
        self.builder.allocator
    }

    pub(crate) fn native_text(
        &mut self,
        content: &'a str,
        span: Span,
    ) -> Result<(NodeId, super::TextAllocation<'a>), L2TemplateError> {
        self.builder.native_text(content, span)
    }

    pub(crate) fn native_element(
        &mut self,
        tag: &'a str,
        namespace: Namespace,
        attributes: vize_l0::Vec<'a, Attribute<'a>>,
        span: Span,
        children: impl FnOnce(&mut RegionBuilder<'_, 'a>, NodeId),
    ) -> Result<(NodeId, super::ElementAllocation<'a>), L2TemplateError> {
        self.builder
            .native_element(tag, namespace, attributes, span, children)
    }

    pub(crate) fn begin_original_for(
        &mut self,
        head: &crate::resolution::ForResolution<'a>,
        span: Span,
    ) -> Result<NodeId, L2TemplateError> {
        self.builder.begin_original_for(head, span)
    }
    pub(crate) fn begin_native_if(
        &mut self,
        input: &crate::lang::js::NativeConditionalInput<'a>,
        span: Span,
    ) -> Result<NodeId, L2TemplateError> {
        self.builder.begin_native_if(input, span)
    }
    pub(crate) fn finish_native_if(
        &mut self,
        node: NodeId,
    ) -> Result<core::ptr::NonNull<crate::op::IfOp<'a>>, L2TemplateError> {
        self.builder.finish_native_if(node)
    }
    pub(crate) fn begin_native_else(
        &mut self,
        node: NodeId,
        input: &vize_l1::markup::AttributeElse<'a>,
    ) -> Result<(), L2TemplateError> {
        self.builder.begin_native_else(node, input)
    }
    pub(crate) fn finish_original_for(
        &mut self,
        node: NodeId,
    ) -> Result<core::ptr::NonNull<crate::op::OriginalForOp<'a>>, L2TemplateError> {
        self.builder.finish_original_for(node)
    }
    pub(crate) fn native_on(
        &mut self,
        handler: &crate::resolution::HandlerResolution<'a>,
        span: Span,
    ) -> Result<(NodeId, core::ptr::NonNull<crate::op::OnOp<'a>>), L2TemplateError> {
        self.builder.native_on(handler, span)
    }
    pub(crate) fn native_model(
        &mut self,
        input: &crate::lang::js::NativeModelInput<'a>,
        kind: crate::file::NativeL2IrModelKind,
    ) -> Result<(NodeId, core::ptr::NonNull<crate::op::ModelOp<'a>>), L2TemplateError> {
        self.builder.native_model(input, kind)
    }

    /// Attach an explicit static named binding before this owner's children.
    pub fn bind(
        &mut self,
        name: &'a str,
        name_span: Span,
        value: ExprRef<'a>,
        span: Span,
    ) -> Result<NodeId, L2TemplateError> {
        self.builder.bind(name, name_span, value, span)
    }

    /// Record that the lowering built an op of `family`, which selects the
    /// passes that publish its facts (a component's slot grouping).
    pub(crate) fn observe(&mut self, family: crate::artifact::OpFamily) {
        self.builder.parts.features = self.builder.parts.features.observing(family);
    }

    /// Attach an object spread before this owner's children.
    pub fn spread(&mut self, value: ExprRef<'a>, span: Span) -> Result<NodeId, L2TemplateError> {
        self.builder.spread(value, span)
    }

    pub fn text(&mut self, content: &'a str, span: Span) -> Result<NodeId, L2TemplateError> {
        self.builder.text(content, span)
    }
    pub fn comment(&mut self, content: &'a str, span: Span) -> Result<NodeId, L2TemplateError> {
        self.builder.comment(content, span)
    }
    pub fn interpolation(
        &mut self,
        expression: ExprRef<'a>,
        span: Span,
    ) -> Result<NodeId, L2TemplateError> {
        self.builder.interpolation(expression, span)
    }
    pub fn child_value(
        &mut self,
        expression: ExprRef<'a>,
        span: Span,
    ) -> Result<NodeId, L2TemplateError> {
        self.builder.child_value(expression, span)
    }
    pub fn slot_probe_late(
        &mut self,
        expression: ExprRef<'a>,
        span: Span,
    ) -> Result<NodeId, L2TemplateError> {
        self.builder.slot_probe_late(expression, span)
    }
    pub fn slot_probe_once(
        &mut self,
        expression: ExprRef<'a>,
        span: Span,
    ) -> Result<NodeId, L2TemplateError> {
        self.builder.slot_probe_once(expression, span)
    }
    /// Create one host-syntax `ui.for`; the callback builds its body, then
    /// optionally its `@empty` region.
    pub fn host_for(
        &mut self,
        head: super::HostForHead<'a>,
        span: Span,
        regions: impl FnOnce(&mut super::HostForBuilder<'_, 'a>, NodeId),
    ) -> Result<NodeId, L2TemplateError> {
        self.builder.host_for(head, span, regions)
    }
    /// Create one array callback `ui.for`; the callback builds its region.
    pub fn callback_for(
        &mut self,
        head: super::CallbackForHead<'a>,
        span: Span,
        children: impl FnOnce(&mut RegionBuilder<'_, 'a>, NodeId),
    ) -> Result<NodeId, L2TemplateError> {
        self.builder.callback_for(head, span, children)
    }
    /// Create one `ui.and`; the callback builds the region a truthy `left`
    /// renders.
    pub fn and(
        &mut self,
        left: ExprRef<'a>,
        span: Span,
        children: impl FnOnce(&mut RegionBuilder<'_, 'a>, NodeId),
    ) -> Result<NodeId, L2TemplateError> {
        self.builder.and(left, span, children)
    }
    /// Preserve complete host evaluation with lazy maximal JSX regions.
    pub fn render_expr(
        &mut self,
        expression: ExprRef<'a>,
        span: Span,
        regions: impl FnOnce(&mut super::RenderExprBuilder<'_, 'a>, NodeId),
    ) -> Result<NodeId, L2TemplateError> {
        self.builder.render_expr(expression, span, regions)
    }
    pub fn render_slot_probe_once(
        &mut self,
        expression: ExprRef<'a>,
        span: Span,
        regions: impl FnOnce(&mut super::RenderExprBuilder<'_, 'a>, NodeId),
    ) -> Result<NodeId, L2TemplateError> {
        self.builder
            .render_slot_probe_once(expression, span, regions)
    }
    pub fn default_slot_value(
        &mut self,
        expression: ExprRef<'a>,
        span: Span,
        regions: impl FnOnce(&mut super::RenderExprBuilder<'_, 'a>, NodeId),
    ) -> Result<NodeId, L2TemplateError> {
        self.builder.default_slot_value(expression, span, regions)
    }
    pub fn slot_object_properties(
        &mut self,
        expression: ExprRef<'a>,
        span: Span,
        regions: impl FnOnce(&mut super::RenderExprBuilder<'_, 'a>, NodeId),
    ) -> Result<NodeId, L2TemplateError> {
        self.builder
            .slot_object_properties(expression, span, regions)
    }
    /// Create one `ui.if`; the callback adds its branches in authored order.
    pub fn conditional(
        &mut self,
        span: Span,
        branches: impl FnOnce(&mut super::BranchBuilder<'_, 'a>, NodeId),
    ) -> Result<NodeId, L2TemplateError> {
        self.builder.conditional(span, branches)
    }
    pub fn element(
        &mut self,
        tag: &'a str,
        namespace: Namespace,
        attributes: vize_l0::Vec<'a, Attribute<'a>>,
        span: Span,
        children: impl FnOnce(&mut RegionBuilder<'_, 'a>, NodeId),
    ) -> Result<NodeId, L2TemplateError> {
        self.builder
            .element(tag, namespace, attributes, span, children)
    }
    pub fn component(
        &mut self,
        name: &'a str,
        attributes: vize_l0::Vec<'a, Attribute<'a>>,
        span: Span,
        children: impl FnOnce(&mut RegionBuilder<'_, 'a>, NodeId),
    ) -> Result<NodeId, L2TemplateError> {
        self.builder.component(name, attributes, span, children)
    }
    pub fn component_callee(
        &mut self,
        callee: crate::op::ComponentCallee<'a>,
        attributes: vize_l0::Vec<'a, Attribute<'a>>,
        span: Span,
        children: impl FnOnce(&mut RegionBuilder<'_, 'a>, NodeId),
    ) -> Result<NodeId, L2TemplateError> {
        self.builder
            .component_callee(callee, attributes, span, children)
    }
    pub fn component_framework_binding(
        &mut self,
        selector: usize,
        attributes: vize_l0::Vec<'a, Attribute<'a>>,
        span: Span,
        children: impl FnOnce(&mut RegionBuilder<'_, 'a>, NodeId),
    ) -> Result<NodeId, L2TemplateError> {
        self.builder
            .component_framework_binding(selector, attributes, span, children)
    }
    pub fn component_framework_binding_with_spelling(
        &mut self,
        selector: usize,
        spelling: crate::op::ComponentTransportSpelling,
        attributes: vize_l0::Vec<'a, Attribute<'a>>,
        span: Span,
        children: impl FnOnce(&mut RegionBuilder<'_, 'a>, NodeId),
    ) -> Result<NodeId, L2TemplateError> {
        self.builder.component_framework_binding_with_spelling(
            selector, spelling, attributes, span, children,
        )
    }
    pub fn record(&mut self, record: ProvenanceRecord) -> Result<(), L2TemplateError> {
        self.builder.record(record)
    }
}
