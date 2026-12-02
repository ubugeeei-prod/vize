//! `<slot>` outlets: `_renderSlot(_ctx.$slots, name, props?, fallback?)`.
//!
//! Matches `vize_atelier_core::codegen/slots/outlet.rs` plus the if/for
//! branch shapes. Static prop keys are camelized.

use crate::targets::dom::artifact::buf::DomLinks;
use vize_l2::expr::{ExprRef, OpaqueReason};
use vize_l2::op::{BindingOp, CommentOp, DynamicName, InterpolationOp, Op, Region, SlotOp};

use super::EmitCx;
use super::EmitError;
use super::UnsupportedReason as Reason;
use super::buf::Buf;
use super::children::{
    emit_create_text_vnode, emit_dynamic_part, emit_interpolation, emit_plain_text_vnode,
    emit_raw_interpolation_or_refuse, emit_slot_compound_parts, emit_to_display_string,
    is_empty_interpolation,
};
use super::hoist::{emit_hoisted_element, is_hoistable};
use super::js::escape_js_string;
use super::outlet_props::emit_props;
use super::prefix::Site;
use super::slots::is_whitespace_text;
use super::vnode::emit_array_child;

pub(super) fn has_forwarded_outlet(region: &Region<'_>) -> bool {
    region.ops.iter().any(op_forwards)
}

fn op_forwards(op: &Op<'_>) -> bool {
    match op {
        Op::Slot(_) => true,
        Op::Element(element) => has_forwarded_outlet(&element.children),
        Op::Component(component) => has_forwarded_outlet(&component.children),
        Op::If(if_op) => if_op
            .branches
            .iter()
            .any(|branch| has_forwarded_outlet(&branch.region)),
        Op::And(and) => has_forwarded_outlet(&and.region),
        Op::For(for_op) => for_op.regions().any(has_forwarded_outlet),
        Op::RenderExpr(host)
        | Op::RenderSlotProbeOnce(host)
        | Op::DefaultSlotValue(host)
        | Op::SlotObjectProperties(host) => host
            .regions
            .iter()
            .any(|part| has_forwarded_outlet(&part.region)),
        Op::OriginalFor(for_op) => has_forwarded_outlet(&for_op.region),
        Op::Text(_)
        | Op::Interpolation(_)
        | Op::ChildValue(_)
        | Op::SlotProbeLate(_)
        | Op::SlotProbeOnce(_)
        | Op::Comment(_) => false,
    }
}

/// Emit `write` inside a slot function: `params` is the authored slot
/// props text when the slot is scoped (`None` for a bare slot). The
/// depth tracks `has_slot_params`; the prefix scope tracks the transform's
/// `enter_v_slot_scope` names and the codegen's `add_slot_params`.
pub(super) fn with_slot_params<T, L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    params: Option<&str>,
    write: impl FnOnce(&mut EmitCx<'_, L>) -> Result<T, EmitError>,
) -> Result<T, EmitError> {
    let scoped = params.is_some();
    if scoped {
        cx.slot_param_depth = cx.slot_param_depth.saturating_add(1);
    }
    let mark = cx.enter_slot_scope(params);
    let result = write(cx);
    cx.leave_scope(mark);
    if scoped {
        cx.slot_param_depth = cx.slot_param_depth.saturating_sub(1);
    }
    result
}

pub(super) fn emit_outlet<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    slot: &SlotOp<'_>,
    key: Option<&str>,
    compact_fallback: bool,
) -> Result<(), EmitError> {
    cx.buf.use_render_slot();
    cx.buf.push(Buf::render_slot_alias());
    cx.buf.push("(_ctx.$slots, ");
    emit_name(cx, slot)?;
    let fallback = meaningful_fallback(&slot.fallback);
    let props = has_props(slot) || key.is_some();
    if fallback {
        cx.buf.push(", ");
        if props {
            emit_props(cx, slot, key)?;
        } else {
            cx.buf.push("{}");
        }
        cx.buf.push(", () => [");
        let split_compound = opens_v_pre(slot, cx.source);
        emit_fallback(
            cx,
            &slot.fallback,
            compact_fallback,
            FallbackTextMode::SlotOutlet { split_compound },
        )?;
        cx.buf.push("]");
        finish_outlet(cx, true, true);
    } else if props {
        skip_region(cx, &slot.fallback);
        cx.buf.push(", ");
        emit_props(cx, slot, key)?;
        finish_outlet(cx, false, true);
    } else {
        skip_region(cx, &slot.fallback);
        finish_outlet(cx, false, false);
    }
    Ok(())
}

fn finish_outlet<L: DomLinks>(cx: &mut EmitCx<'_, L>, fallback: bool, props: bool) {
    if cx.no_slotted {
        if !fallback {
            if !props {
                cx.buf.push(", {}");
            }
            cx.buf.push(", undefined");
        }
        cx.buf.push(", true");
    }
    cx.buf.push(")");
}

fn emit_name<L: DomLinks>(cx: &mut EmitCx<'_, L>, slot: &SlotOp<'_>) -> Result<(), EmitError> {
    match &slot.name {
        DynamicName::Static(name) => {
            cx.buf.push("\"");
            cx.buf.push(escape_js_string(name).as_str());
            cx.buf.push("\"");
            Ok(())
        }
        DynamicName::Dynamic(expr) => {
            if super::js::expr_source(expr, false).is_none() {
                return Err(EmitError::unsupported_at(
                    Reason::SlotOutletNameNotJs,
                    expr.span(),
                ));
            }
            if cx.prefixing() {
                return cx.push_prefixed_expr(expr, Site::Expression);
            }
            if let Some(source) = super::js::expr_source(expr, false) {
                cx.push_node_expr(source.as_str(), expr.source(), expr.span());
            }
            Ok(())
        }
    }
}

fn has_props(slot: &SlotOp<'_>) -> bool {
    !slot.attributes.is_empty()
        || slot
            .bindings
            .iter()
            .any(|binding| !matches!(binding, BindingOp::SlotContent(_) | BindingOp::VueCloak(_)))
}

fn meaningful_fallback(region: &Region<'_>) -> bool {
    region
        .ops
        .iter()
        .any(|op| !is_whitespace_text(op) && !super::annotations::is_annotation(op))
}

#[derive(Clone, Copy)]
pub(super) enum FallbackTextMode {
    SlotOutlet { split_compound: bool },
    BuiltinArray,
}

pub(super) fn emit_fallback<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    region: &Region<'_>,
    compact: bool,
    text_mode: FallbackTextMode,
) -> Result<(), EmitError> {
    if !compact {
        cx.buf.indent();
    }
    let mut first = true;
    for op in region.ops.iter() {
        if super::annotations::skip(cx, op) {
            continue;
        }
        if is_whitespace_text(op) {
            let _id = cx.walk.mint();
            continue;
        }
        emit_fallback_units(cx, op, compact, text_mode, &mut first)?;
    }
    if !compact {
        cx.buf.deindent();
        cx.buf.newline();
    }
    Ok(())
}

fn start_fallback_item<L: DomLinks>(cx: &mut EmitCx<'_, L>, compact: bool, first: &mut bool) {
    if !*first {
        cx.buf.push(",");
    }
    *first = false;
    if !compact {
        cx.buf.newline();
    }
}

fn emit_fallback_units<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    op: &Op<'_>,
    compact: bool,
    text_mode: FallbackTextMode,
    first: &mut bool,
) -> Result<(), EmitError> {
    match op {
        Op::Text(_) => {
            start_fallback_item(cx, compact, first);
            emit_create_text_vnode(cx, core::slice::from_ref(op))
        }
        Op::Interpolation(interp) => emit_fallback_interp(cx, interp, compact, text_mode, first),
        Op::Comment(comment) => emit_fallback_comment(cx, comment, compact, first),
        Op::Element(element) if cx.hoist_static && is_hoistable(element, cx.is_ts) => {
            start_fallback_item(cx, compact, first);
            emit_hoisted_element(cx, element)
        }
        Op::Element(_) => {
            start_fallback_item(cx, compact, first);
            emit_fallback_element(cx, op)
        }
        Op::Component(_)
        | Op::If(_)
        | Op::And(_)
        | Op::For(_)
        | Op::Slot(_)
        | Op::RenderExpr(_)
        | Op::RenderSlotProbeOnce(_)
        | Op::DefaultSlotValue(_)
        | Op::SlotObjectProperties(_)
        | Op::ChildValue(_)
        | Op::SlotProbeLate(_)
        | Op::SlotProbeOnce(_) => {
            start_fallback_item(cx, compact, first);
            emit_array_child(cx, op, false, false)
        }
        Op::OriginalFor(for_op) => Err(EmitError::original_for_provider_unavailable(for_op)),
    }
}

fn emit_fallback_element<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    op: &Op<'_>,
) -> Result<(), EmitError> {
    let previous = cx.static_cache;
    cx.static_cache = true;
    let result = emit_array_child(cx, op, false, false);
    cx.static_cache = previous;
    result
}

fn emit_fallback_comment<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    comment: &CommentOp<'_>,
    compact: bool,
    first: &mut bool,
) -> Result<(), EmitError> {
    start_fallback_item(cx, compact, first);
    let _id = cx.walk.mint();
    super::children::emit_comment_vnode(cx, comment);
    Ok(())
}

/// Slot outlets normalize text entries to VNodes. Builtin component arrays use
/// Vue's older `generate_node` shape instead: lone expressions stay raw and a
/// compound run keeps its original child boundaries.
fn emit_fallback_interp<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    interp: &InterpolationOp<'_>,
    compact: bool,
    text_mode: FallbackTextMode,
    first: &mut bool,
) -> Result<(), EmitError> {
    let id = cx.walk.mint();
    // A slot emitted directly as an array child normalizes its lone text to a
    // VNode. The compact branch/template path follows legacy `generate_node`,
    // which keeps a lone interpolation as the raw display-string expression.
    let normalize_text = matches!(text_mode, FallbackTextMode::SlotOutlet { .. }) && !compact;
    let split_compound = match text_mode {
        // Compact branch/template outlets follow the legacy child walk too:
        // preserve each authored text/interpolation boundary instead of
        // merging the whole compound into one text VNode.
        FallbackTextMode::SlotOutlet { split_compound } => split_compound || compact,
        FallbackTextMode::BuiltinArray => true,
    };
    match interp.expression {
        ExprRef::Js(_) => {
            start_fallback_item(cx, compact, first);
            if normalize_text {
                emit_fallback_interpolation_vnode(cx, interp, id)
            } else {
                emit_interpolation(cx, interp, id)
            }
        }
        ExprRef::Opaque(opaque) if opaque.reason == OpaqueReason::Compound => {
            let id = id.ok_or(EmitError::unsupported_at(
                Reason::WalkIdOverflow,
                interp.span,
            ))?;
            let parts = cx
                .texts
                .get(id)
                .ok_or(EmitError::unsupported_at_node(
                    Reason::MissingTextFacts,
                    interp.span,
                    id,
                ))?
                .parts
                .clone();
            if split_compound {
                for part in parts.iter() {
                    start_fallback_item(cx, compact, first);
                    if part.dynamic {
                        emit_dynamic_part(
                            cx,
                            part.text.as_str(),
                            L::at(|| part.span),
                            part.raw_html,
                            Site::Expression,
                        )?;
                    } else {
                        emit_plain_text_vnode(cx, part.text.as_str(), L::at(|| part.span));
                    }
                }
                Ok(())
            } else {
                start_fallback_item(cx, compact, first);
                emit_slot_compound_parts(cx, &parts, interp.span)
            }
        }
        ExprRef::Opaque(opaque) if is_empty_interpolation(opaque) => {
            start_fallback_item(cx, compact, first);
            if normalize_text {
                emit_fallback_interpolation_vnode(cx, interp, id)
            } else {
                emit_to_display_string(cx, "", L::unauthored());
                Ok(())
            }
        }
        _ => {
            start_fallback_item(cx, compact, first);
            emit_raw_interpolation_or_refuse(cx, interp.expression)
        }
    }
}

fn emit_fallback_interpolation_vnode<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    interp: &InterpolationOp<'_>,
    id: Option<vize_l0::id::NodeId>,
) -> Result<(), EmitError> {
    cx.buf.use_create_text();
    cx.buf.push(Buf::create_text_alias());
    cx.buf.push("(");
    emit_interpolation(cx, interp, id)?;
    cx.buf.push(", 1 /* TEXT */)");
    Ok(())
}

/// The old/default DOM provider keeps a `v-pre` slot outlet's fallback text
/// parts separate. L2 otherwise merges adjacent slot fallback text to match
/// Vue, so retain the authored boundary only for this compatibility surface.
fn opens_v_pre(slot: &SlotOp<'_>, source: &str) -> bool {
    let opening = slot
        .span
        .slice(source)
        .split_once('>')
        .map_or("", |(open, _)| open);
    opening.split_ascii_whitespace().skip(1).any(|part| {
        part.strip_prefix("v-pre").is_some_and(|suffix| {
            suffix.is_empty()
                || suffix.starts_with('=')
                || suffix.starts_with('.')
                || suffix.starts_with(':')
                || suffix.starts_with('[')
        })
    })
}

fn skip_region<L: DomLinks>(cx: &mut EmitCx<'_, L>, region: &Region<'_>) {
    for op in region.ops.iter() {
        skip_op(cx, op);
    }
}

fn skip_op<L: DomLinks>(cx: &mut EmitCx<'_, L>, op: &Op<'_>) {
    let _id = cx.walk.mint();
    match op {
        Op::Element(element) => {
            cx.walk.skip(element.bindings.len());
            skip_region(cx, &element.children);
        }
        Op::Component(component) => {
            cx.walk.skip_callee(&component.callee);
            cx.walk.skip(component.bindings.len());
            skip_region(cx, &component.children);
        }
        Op::If(if_op) => {
            for branch in if_op.branches.iter() {
                skip_region(cx, &branch.region);
            }
        }
        Op::And(and) => skip_region(cx, &and.region),
        Op::For(for_op) => for_op.regions().for_each(|region| skip_region(cx, region)),
        Op::RenderExpr(host)
        | Op::RenderSlotProbeOnce(host)
        | Op::DefaultSlotValue(host)
        | Op::SlotObjectProperties(host) => host
            .regions
            .iter()
            .for_each(|part| skip_region(cx, &part.region)),
        Op::OriginalFor(for_op) => skip_region(cx, &for_op.region),
        Op::Slot(slot) => {
            cx.walk.skip(slot.bindings.len());
            skip_region(cx, &slot.fallback);
        }
        Op::Text(_)
        | Op::Interpolation(_)
        | Op::ChildValue(_)
        | Op::SlotProbeLate(_)
        | Op::SlotProbeOnce(_)
        | Op::Comment(_) => {}
    }
}
