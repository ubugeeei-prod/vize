//! Lazy JSX checks remain inside their authored host's lexical scopes.
use super::module::{Cx, ModuleProjectionError};
use super::ops::{self, Items};
use super::output::LinkRole;
use vize_l0::Span;
use vize_l2::op::RenderExprOp;
use vize_l2::op::render_expr::{RetainedSlotRole, validate_retained_slot_regions};

pub(super) fn write(cx: &mut Cx<'_>, host: &RenderExprOp<'_>) -> Result<(), ModuleProjectionError> {
    vize_l2::op::render_expr::validate_render_regions(
        host.expression,
        host.regions.iter().map(|part| part.span),
    )
    .map_err(|_| ModuleProjectionError::Span)?;
    write_checked(cx, host)
}

pub(super) fn write_retained(
    cx: &mut Cx<'_>,
    host: &RenderExprOp<'_>,
    role: RetainedSlotRole,
) -> Result<(), ModuleProjectionError> {
    validate_retained_slot_regions(
        host.expression,
        host.regions.iter().map(|part| part.span),
        role,
    )
    .map_err(|_| ModuleProjectionError::Span)?;
    write_checked(cx, host)
}

fn write_checked(cx: &mut Cx<'_>, host: &RenderExprOp<'_>) -> Result<(), ModuleProjectionError> {
    let span = host.expression.span();
    cx.anchor(host.span, LinkRole::Expression, |cx| {
        cx.out.push("(");
        let mut cursor = span.start;
        for part in &host.regions {
            cx.script(Span::new(cursor, part.span.start))?;
            cx.anchor(part.span, LinkRole::Expression, |cx| {
                cx.out.push("([");
                ops::region(cx, &part.region, &mut Items::new())?;
                cx.out.push("] as unknown as ");
                cx.out.push(super::helpers::RE_RENDER_ROOT);
                cx.out.push(")");
                Ok(())
            })?;
            cursor = part.span.end;
        }
        cx.script(Span::new(cursor, span.end))?;
        cx.out.push(")");
        Ok(())
    })
}
