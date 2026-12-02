//! Authored host expressions with exclusively owned, lazy JSX substitutions.
pub(super) mod children;
pub(super) mod probe;
pub(super) mod slots;

use super::{EmitCx, EmitError, UnsupportedReason as Reason, buf::DomLinks};
use vize_l0::Span;
use vize_l2::expr::ExprRef;
use vize_l2::op::render_expr::{
    RetainedSlotRole, object_properties, validate_retained_slot_regions,
};
use vize_l2::op::render_expr::{contains_typescript, fragments};
use vize_l2::op::{BindingOp, Op, Region, RenderExprOp};

/// The host, including its callbacks and control flow, retains evaluation ownership.
pub(super) fn emit<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    host: &RenderExprOp<'_>,
) -> Result<(), EmitError> {
    vize_l2::op::render_expr::validate_render_regions(
        host.expression,
        host.regions.iter().map(|part| part.span),
    )
    .map_err(|_| EmitError::unsupported_at(Reason::RenderExpressionContract, host.span))?;
    emit_range(cx, host, None)
}

pub(super) fn emit_retained<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    host: &RenderExprOp<'_>,
    role: RetainedSlotRole,
) -> Result<(), EmitError> {
    validate_retained_slot_regions(
        host.expression,
        host.regions.iter().map(|part| part.span),
        role,
    )
    .map_err(|_| EmitError::unsupported_at(Reason::RenderExpressionContract, host.span))?;
    let range = match role {
        RetainedSlotRole::DefaultValue => None,
        RetainedSlotRole::ObjectProperties => {
            Some(object_properties(host.expression).map_err(|_| {
                EmitError::unsupported_at(Reason::RenderExpressionContract, host.span)
            })?)
        }
    };
    emit_range(cx, host, range)
}

/// A property sequence used as an ordinary value needs its original object shell.
pub(super) fn emit_object_value<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    host: &RenderExprOp<'_>,
) -> Result<(), EmitError> {
    cx.buf.push("{");
    emit_retained(cx, host, RetainedSlotRole::ObjectProperties)?;
    cx.buf.push("}");
    Ok(())
}

fn emit_range<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    host: &RenderExprOp<'_>,
    range: Option<Span>,
) -> Result<(), EmitError> {
    let ExprRef::Js(js) = host.expression else {
        return Err(EmitError::unsupported_at(
            Reason::RenderExpressionContract,
            host.span,
        ));
    };
    if cx.prefix_identifiers {
        return Err(EmitError::unsupported_at(
            Reason::RenderExpressionPrefix,
            host.span,
        ));
    }
    if contains_typescript(js.ast) {
        return Err(EmitError::unsupported_at(
            Reason::RenderExpressionTypeScript,
            host.span,
        ));
    }
    for part in &host.regions {
        admit(&part.region)?;
    }
    let fragments = fragments(js.ast);
    let saved = (
        cx.untracked_children,
        cx.lazy_render_children,
        cx.hoist_static,
        cx.hoist_static_vnodes,
        cx.static_cache,
        cx.cache_handlers,
        cx.in_v_for,
        cx.if_branch_key,
    );
    cx.untracked_children = true;
    cx.lazy_render_children = true;
    cx.hoist_static = false;
    cx.hoist_static_vnodes = false;
    cx.static_cache = false;
    cx.cache_handlers = false;
    // A host callback is ordinary JS; it does not create template loop refs.
    cx.in_v_for = false;
    let emitted = (|| {
        let grouped = range.is_none();
        let range = range.unwrap_or(js.span);
        if grouped {
            cx.buf.push("(");
        }
        let mut cursor = range.start;
        for (part, fragment) in host.regions.iter().zip(fragments) {
            if part.span.start < range.start || part.span.end > range.end {
                return Err(EmitError::unsupported_at(
                    Reason::RenderExpressionContract,
                    host.span,
                ));
            }
            chunk(cx, js.source, js.span, cursor, part.span.start)?;
            cx.buf.push("(");
            cx.if_branch_key = 0;
            if fragment {
                emit_fragment(cx, &part.region)?;
            } else {
                super::fragment::emit_root(cx, &part.region)?;
            }
            cx.buf.push(")");
            cursor = part.span.end;
        }
        chunk(cx, js.source, js.span, cursor, range.end)?;
        if grouped {
            cx.buf.push(")");
        }
        Ok(())
    })();
    (
        cx.untracked_children,
        cx.lazy_render_children,
        cx.hoist_static,
        cx.hoist_static_vnodes,
        cx.static_cache,
        cx.cache_handlers,
        cx.in_v_for,
        cx.if_branch_key,
    ) = saved;
    emitted
}

fn chunk<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    source: &str,
    owner: Span,
    from: u32,
    to: u32,
) -> Result<(), EmitError> {
    let text = from
        .checked_sub(owner.start)
        .zip(to.checked_sub(owner.start))
        .and_then(|(from, to)| source.get(from as usize..to as usize))
        .ok_or_else(|| EmitError::unsupported_at(Reason::RenderExpressionContract, owner))?;
    cx.buf.push_linked(text, Span::new(from, to));
    Ok(())
}

/// Cache keys and asset resolution must not escape the host invocation.
/// These surfaces stay typed refusals until they have invocation-local realization.
fn bindings(bindings: &[BindingOp<'_>], span: Span) -> Result<(), EmitError> {
    if bindings.iter().any(|binding| {
        matches!(
            binding,
            BindingOp::Model(_)
                | BindingOp::VueOnce(_)
                | BindingOp::VueMemo(_)
                | BindingOp::VueDirective(_)
                | BindingOp::SlotContent(_)
                | BindingOp::VueSlotScope(_)
        )
    }) {
        return Err(EmitError::unsupported_at(
            Reason::RenderExpressionBinding,
            span,
        ));
    }
    Ok(())
}

fn admit(region: &Region<'_>) -> Result<(), EmitError> {
    vize_l0::ensure_sufficient_stack(|| {
        for op in &region.ops {
            match op {
                Op::Element(element) => {
                    bindings(&element.bindings, element.span)?;
                    admit(&element.children)?;
                }
                Op::Component(component) => {
                    if matches!(&component.callee, vize_l2::op::ComponentCallee::Asset(_)) {
                        return Err(EmitError::unsupported_at(
                            Reason::RenderExpressionBinding,
                            component.span,
                        ));
                    }
                    bindings(&component.bindings, component.span)?;
                    admit(&component.children)?;
                }
                Op::If(conditional) => {
                    for branch in &conditional.branches {
                        admit(&branch.region)?;
                    }
                }
                Op::And(and) => admit(&and.region)?,
                Op::For(each) => {
                    for region in each.regions() {
                        admit(region)?;
                    }
                }
                Op::OriginalFor(each) => {
                    return Err(EmitError::original_for_provider_unavailable(each));
                }
                Op::RenderExpr(host)
                | Op::RenderSlotProbeOnce(host)
                | Op::DefaultSlotValue(host)
                | Op::SlotObjectProperties(host) => {
                    for part in &host.regions {
                        admit(&part.region)?;
                    }
                }
                Op::Slot(slot) => {
                    bindings(&slot.bindings, slot.span)?;
                    admit(&slot.fallback)?;
                }
                Op::Text(_)
                | Op::Interpolation(_)
                | Op::ChildValue(_)
                | Op::SlotProbeLate(_)
                | Op::SlotProbeOnce(_)
                | Op::Comment(_) => {}
            }
        }
        Ok(())
    })
}

/// JSX fragments always produce a Fragment VNode, even with zero or one child.
fn emit_fragment<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    region: &Region<'_>,
) -> Result<(), EmitError> {
    cx.buf.use_create_vnode();
    cx.buf.use_fragment();
    cx.buf
        .push_helper(crate::targets::dom::artifact::helper::Helper::CreateVNode);
    cx.buf.push("(");
    cx.buf
        .push_helper(crate::targets::dom::artifact::helper::Helper::Fragment);
    cx.buf.push(", null, ");
    if region.ops.is_empty() {
        cx.buf.push("null");
    } else {
        super::vnode_children::emit_children(cx, region, true, false, false)?;
    }
    cx.buf.push(")");
    Ok(())
}
