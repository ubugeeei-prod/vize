//! Explicit ordinary callee construction, without original-source authority.

use super::{Builder, L2TemplateError, Owner, RegionBuilder, check};
use crate::op::Attribute;
use vize_l0::{Span, id::NodeId};

impl<'a> Builder<'a> {
    pub fn component(
        &mut self,
        name: &'a str,
        attributes: vize_l0::Vec<'a, Attribute<'a>>,
        span: Span,
        children: impl FnOnce(&mut RegionBuilder<'_, 'a>, NodeId),
    ) -> Result<NodeId, L2TemplateError> {
        self.component_callee(
            crate::op::ComponentCallee::Asset(name),
            attributes,
            span,
            children,
        )
    }

    /// Build an explicit call policy; a direct attachment is numbered before props.
    pub fn component_callee(
        &mut self,
        callee: crate::op::ComponentCallee<'a>,
        attributes: vize_l0::Vec<'a, Attribute<'a>>,
        span: Span,
        children: impl FnOnce(&mut RegionBuilder<'_, 'a>, NodeId),
    ) -> Result<NodeId, L2TemplateError> {
        let id = self.prepare_owner(&attributes, span)?;
        if let Some(value) = callee.direct_value() {
            let attached = id
                .index()
                .checked_add(1)
                .and_then(NodeId::from_index)
                .ok_or(L2TemplateError::NodeLimit)?;
            check::owned_span(self.parts.source, attached, value.span, Some(span))?;
            check::expression(self.parts.source, attached, value.expression, value.span)?;
        }
        if let crate::op::ComponentCallee::FrameworkSelection(selection) = &callee
            && selection.kind() == crate::op::FrameworkSelectorKind::Attribute
        {
            selection
                .validate(&attributes, &[])
                .map_err(|reason| L2TemplateError::InvalidComponentCallee { node: id, reason })?;
        }
        self.children(Owner::Component { callee, attributes }, span, id, children)?;
        Ok(id)
    }

    /// Select an existing binding built by this owner's callback, without
    /// moving it or allocating a duplicate expression attachment.
    pub fn component_framework_binding(
        &mut self,
        selector: usize,
        attributes: vize_l0::Vec<'a, Attribute<'a>>,
        span: Span,
        children: impl FnOnce(&mut RegionBuilder<'_, 'a>, NodeId),
    ) -> Result<NodeId, L2TemplateError> {
        self.component_framework_binding_with_spelling(
            selector,
            crate::op::ComponentTransportSpelling::Lowercase,
            attributes,
            span,
            children,
        )
    }

    /// Preserve the former raw spelling while selecting the same current slot.
    pub fn component_framework_binding_with_spelling(
        &mut self,
        selector: usize,
        spelling: crate::op::ComponentTransportSpelling,
        attributes: vize_l0::Vec<'a, Attribute<'a>>,
        span: Span,
        children: impl FnOnce(&mut RegionBuilder<'_, 'a>, NodeId),
    ) -> Result<NodeId, L2TemplateError> {
        self.component_callee(
            crate::op::ComponentCallee::FrameworkSelection(
                crate::op::FrameworkSelection::pending_binding(selector)
                    .with_transport_spelling(spelling),
            ),
            attributes,
            span,
            children,
        )
    }
}
