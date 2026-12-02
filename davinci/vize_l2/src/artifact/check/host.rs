//! Validate declared host uses against their current retained ASTs.

use super::{ExprRef, L2TemplateError, L2TemplateParts, NodeId, NodeRef, Op, Span};
use crate::op::render_expr::RetainedSlotRole;

pub(super) fn validate(
    parts: &L2TemplateParts<'_>,
    id: NodeId,
    node: NodeRef<'_, '_>,
) -> Result<(), L2TemplateError> {
    match node {
        NodeRef::Op(op) => match op {
            Op::RenderExpr(host) | Op::RenderSlotProbeOnce(host) => super::render_expression(
                parts.source,
                id,
                host.expression,
                host.span,
                host.regions.iter().map(|region| region.span),
            ),
            Op::DefaultSlotValue(host) => retained_slot_expression(
                parts.source,
                id,
                host.expression,
                host.span,
                host.regions.iter().map(|region| region.span),
                RetainedSlotRole::DefaultValue,
            ),
            Op::SlotObjectProperties(host) => retained_slot_expression(
                parts.source,
                id,
                host.expression,
                host.span,
                host.regions.iter().map(|region| region.span),
                RetainedSlotRole::ObjectProperties,
            ),
            Op::Element(_)
            | Op::Component(_)
            | Op::Text(_)
            | Op::Interpolation(_)
            | Op::ChildValue(_)
            | Op::Comment(_)
            | Op::If(_)
            | Op::For(_)
            | Op::OriginalFor(_)
            | Op::Slot(_)
            | Op::And(_)
            | Op::SlotProbeLate(_)
            | Op::SlotProbeOnce(_) => Ok(()),
        },
        NodeRef::Binding(_) | NodeRef::Callee(_) => Ok(()),
    }
}

pub(in crate::artifact) fn retained_slot_expression(
    source: &str,
    id: NodeId,
    expression: ExprRef<'_>,
    owner: Span,
    spans: impl IntoIterator<Item = Span>,
    role: crate::op::render_expr::RetainedSlotRole,
) -> Result<(), L2TemplateError> {
    super::expression(source, id, expression, owner)?;
    if !matches!(expression, ExprRef::Js(js) if js.matches_authored_source(source) && source.get(js.span.start as usize..js.span.end as usize) == Some(js.source))
        || crate::op::render_expr::validate_retained_slot_regions(expression, spans, role).is_err()
    {
        return Err(L2TemplateError::InvalidRenderExpr {
            node: id,
            span: owner,
        });
    }
    Ok(())
}
