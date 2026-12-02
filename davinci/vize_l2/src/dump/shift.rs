//! Checked coordinate changes in the owned raw transport, without source authority.

use super::{
    Attribute as DumpAttribute, Binding as DumpBinding, Expr as DumpExpr,
    ForBinding as DumpForBinding, Name as DumpName, Op as DumpOp,
};
use vize_l0::Span;

/// A shifted coordinate leaves the shared u32 source-coordinate range.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ShiftRange;

/// Shift all owned transport spans. On error this mutable transport may contain
/// a shifted prefix; callers retaining the original must operate on a clone.
pub fn try_shift_ops(ops: &mut [DumpOp], from: u32, to: u32) -> Result<(), ShiftRange> {
    let mut valid = true;
    let mut shift = |span: &mut Span| {
        valid &= offset_span(span, from, to).is_ok();
    };
    shift_ops(ops, &mut shift);
    if valid { Ok(()) } else { Err(ShiftRange) }
}

pub(crate) fn offset_span(span: &mut Span, from: u32, to: u32) -> Result<(), ShiftRange> {
    let delta = i64::from(to) - i64::from(from);
    let start = u32::try_from(i64::from(span.start) + delta).map_err(|_| ShiftRange)?;
    let end = u32::try_from(i64::from(span.end) + delta).map_err(|_| ShiftRange)?;
    *span = Span::new(start, end);
    Ok(())
}

type Shift<'s> = dyn FnMut(&mut Span) + 's;

fn shift_op(op: &mut DumpOp, shift: &mut Shift<'_>) {
    match op {
        DumpOp::Element(element) => {
            shift(&mut element.span);
            shift_owner(&mut element.attributes, &mut element.bindings, shift);
            shift_ops(&mut element.children, shift);
        }
        DumpOp::Component(component) => {
            shift(&mut component.span);
            shift_owner(&mut component.attributes, &mut component.bindings, shift);
            shift_ops(&mut component.children, shift);
        }
        DumpOp::Text(text) => shift(&mut text.span),
        DumpOp::Interpolation(interpolation) | DumpOp::ChildValue(interpolation) => {
            shift(&mut interpolation.span);
            shift_expr(&mut interpolation.expression, shift);
        }
        DumpOp::Comment(comment) => shift(&mut comment.span),
        DumpOp::If(if_op) => {
            shift(&mut if_op.span);
            for branch in &mut if_op.branches {
                shift(&mut branch.span);
                if let Some(condition) = &mut branch.condition {
                    shift_expr(condition, shift);
                }
                shift_ops(&mut branch.ops, shift);
            }
        }
        DumpOp::For(for_op) => {
            shift(&mut for_op.span);
            shift_for_binding(&mut for_op.binding, shift);
            shift_ops(&mut for_op.ops, shift);
            if let Some(host) = &mut for_op.host {
                if let Some(key) = &mut host.key {
                    shift_expr(key, shift);
                }
                if let Some(empty) = &mut host.empty {
                    shift_ops(empty, shift);
                }
            }
        }
        DumpOp::And(and) => {
            shift(&mut and.span);
            shift_expr(&mut and.left, shift);
            shift_ops(&mut and.ops, shift);
        }
        DumpOp::RenderExpr(host) => {
            shift(&mut host.span);
            shift_expr(&mut host.expression, shift);
            for region in &mut host.regions {
                shift(&mut region.span);
                shift_ops(&mut region.ops, shift);
            }
        }
        DumpOp::OriginalFor(for_op) => {
            shift(&mut for_op.span);
            shift_ops(&mut for_op.ops, shift);
        }
        DumpOp::Slot(slot) => {
            shift(&mut slot.span);
            shift_name(&mut slot.name, shift);
            shift_owner(&mut slot.attributes, &mut slot.bindings, shift);
            shift_ops(&mut slot.fallback, shift);
        }
    }
}

fn shift_ops(ops: &mut [DumpOp], shift: &mut Shift<'_>) {
    for op in ops {
        shift_op(op, shift);
    }
}

fn shift_owner(
    attributes: &mut [DumpAttribute],
    bindings: &mut [DumpBinding],
    shift: &mut Shift<'_>,
) {
    shift_attributes(attributes, shift);
    for binding in bindings {
        shift_binding(binding, shift);
    }
}

fn shift_attributes(attributes: &mut [DumpAttribute], shift: &mut Shift<'_>) {
    for attribute in attributes {
        shift(&mut attribute.span);
    }
}

fn shift_binding(binding: &mut DumpBinding, shift: &mut Shift<'_>) {
    match binding {
        DumpBinding::Bind(bind) => {
            shift(&mut bind.span);
            shift_opt_name(&mut bind.name, shift);
            shift_opt_expr(&mut bind.value, shift);
        }
        DumpBinding::On(on) => {
            shift(&mut on.span);
            shift_opt_name(&mut on.name, shift);
            shift_opt_expr(&mut on.handler, shift);
        }
        DumpBinding::Model(model) => {
            shift(&mut model.span);
            shift_expr(&mut model.contract.read, shift);
            shift_expr(&mut model.contract.write, shift);
            shift_opt_name(&mut model.argument, shift);
            shift_attributes(&mut model.attributes, shift);
        }
        DumpBinding::SlotContent(content) => {
            shift(&mut content.span);
            shift_opt_name(&mut content.name, shift);
            shift_opt_expr(&mut content.params, shift);
        }
        DumpBinding::VueDirective(directive) => {
            shift(&mut directive.span);
            shift_opt_name(&mut directive.argument, shift);
            shift_opt_expr(&mut directive.value, shift);
        }
        DumpBinding::SlotsObject(object) => {
            shift(&mut object.span);
            shift_expr(&mut object.value, shift);
        }
        DumpBinding::VueCssBind(bind) => {
            shift(&mut bind.span);
            shift_expr(&mut bind.value, shift);
        }
        DumpBinding::VueSync(sync) => {
            shift(&mut sync.span);
            shift_expr(&mut sync.value, shift);
        }
        DumpBinding::VueSlotScope(scope) => {
            shift(&mut scope.span);
            shift_opt_expr(&mut scope.params, shift);
        }
        DumpBinding::VueOnce(once) => shift(&mut once.span),
        DumpBinding::VueMemo(memo) => {
            shift(&mut memo.span);
            shift_expr(&mut memo.value, shift);
        }
        DumpBinding::VueShow(show) => {
            shift(&mut show.span);
            shift_expr(&mut show.value, shift);
        }
        DumpBinding::VueHtml(html) => {
            shift(&mut html.span);
            shift_opt_expr(&mut html.value, shift);
        }
        DumpBinding::VueText(text) => {
            shift(&mut text.span);
            shift_opt_expr(&mut text.value, shift);
        }
        DumpBinding::VueCloak(cloak) => shift(&mut cloak.span),
    }
}

fn shift_for_binding(binding: &mut DumpForBinding, shift: &mut Shift<'_>) {
    shift_expr(&mut binding.source, shift);
    shift_expr(&mut binding.value, shift);
    shift_opt_expr(&mut binding.key, shift);
    shift_opt_expr(&mut binding.index, shift);
}

fn shift_name(name: &mut DumpName, shift: &mut Shift<'_>) {
    match name {
        DumpName::Static(_) => {}
        DumpName::Dynamic(expr) => shift_expr(expr, shift),
    }
}

fn shift_opt_name(name: &mut Option<DumpName>, shift: &mut Shift<'_>) {
    if let Some(name) = name {
        shift_name(name, shift);
    }
}

fn shift_opt_expr(expr: &mut Option<DumpExpr>, shift: &mut Shift<'_>) {
    if let Some(expr) = expr {
        shift_expr(expr, shift);
    }
}

fn shift_expr(expr: &mut DumpExpr, shift: &mut Shift<'_>) {
    match expr {
        DumpExpr::Js { span, .. }
        | DumpExpr::Opaque { span, .. }
        | DumpExpr::Foreign { span, .. }
        | DumpExpr::Filter { span, .. } => shift(span),
    }
}
