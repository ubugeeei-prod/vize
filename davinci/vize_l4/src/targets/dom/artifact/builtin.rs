//! Vue built-in component helpers (`Teleport`, `KeepAlive`, `Transition`,
//! `Suspense`, `TransitionGroup`, `BaseTransition`).
//!
//! Teleport / KeepAlive take a raw children array (`generate_node` per
//! child). KeepAlive always carries `DYNAMIC_SLOTS`. Teleport / KeepAlive
//! / Suspense stay `createBlock` even when nested.

use crate::targets::dom::artifact::buf::DomLinks;
use vize_l2::op::{
    BindingOp, CalleeValue, ComponentCallee, ComponentOp, ComponentRuntimeValue, Namespace, Op,
    Region,
};

use super::EmitCx;
use super::EmitError;
use super::UnsupportedReason as Reason;
use super::helper::Helper;
use super::outlet;
use super::props::bind_value;
use super::slots;

pub(super) fn helper(name: &str) -> Option<Helper> {
    match name {
        "Teleport" | "teleport" => Some(Helper::Teleport),
        "Suspense" | "suspense" => Some(Helper::Suspense),
        "KeepAlive" | "keep-alive" => Some(Helper::KeepAlive),
        "BaseTransition" | "base-transition" => Some(Helper::BaseTransition),
        "Transition" | "transition" => Some(Helper::Transition),
        "TransitionGroup" | "transition-group" => Some(Helper::TransitionGroup),
        _ => None,
    }
}

pub(super) fn is_reserved_name(component: &ComponentOp<'_>, _source: &str) -> bool {
    match &component.callee {
        ComponentCallee::Asset(name) => helper(name).is_some(),
        ComponentCallee::DirectValue(_, _)
        | ComponentCallee::ResolvedAssetSlots(_)
        | ComponentCallee::ResolvedAssetArray(_)
        | ComponentCallee::RuntimeValue(_, _) => false,
        ComponentCallee::FrameworkSelection(_) => true,
    }
}

pub(super) fn forces_block(component: &ComponentOp<'_>, _source: &str) -> bool {
    match &component.callee {
        ComponentCallee::Asset(name) => matches!(
            *name,
            "Teleport" | "teleport" | "Suspense" | "suspense" | "KeepAlive" | "keep-alive"
        ),
        ComponentCallee::DirectValue(_, _)
        | ComponentCallee::ResolvedAssetSlots(_)
        | ComponentCallee::ResolvedAssetArray(_)
        | ComponentCallee::RuntimeValue(_, _) => false,
        ComponentCallee::FrameworkSelection(_) => true,
    }
}

pub(super) fn emit_direct_tag<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    value: &CalleeValue<'_>,
) -> Result<(), EmitError> {
    let sequence = matches!(&value.expression, vize_l2::expr::ExprRef::Js(js)
        if matches!(js.ast, oxc_ast::ast::Expression::SequenceExpression(_)));
    if sequence {
        cx.buf.push("(");
    }
    // Callee values are expressions, never HTML attribute contents. Keep AST
    // scope and source links; JS argument evaluation runs this before props.
    cx.push_prefixed_expr(&value.expression, super::prefix::Site::Expression)?;
    if sequence {
        cx.buf.push(")");
    }
    Ok(())
}

pub(super) fn emit_dynamic_tag<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    component: &ComponentOp<'_>,
    selector: super::component::selector::PropFilter<'_>,
) -> Result<bool, EmitError> {
    use super::component::selector::PropFilter;
    if !matches!(&component.callee, ComponentCallee::FrameworkSelection(_)) {
        return Ok(false);
    }
    cx.buf.use_helper(Helper::ResolveDynamicComponent);
    cx.buf.push(Helper::ResolveDynamicComponent.alias());
    cx.buf.push("(");
    match selector {
        PropFilter::Binding(BindingOp::Bind(bind)) => bind_value(bind)?.emit_authored(cx, bind)?,
        PropFilter::Attribute(attr) => {
            // Compatibility static payload channel, with exactly its existing
            // spelling behavior. This is no cooked-text/native certificate.
            cx.buf.push("\"");
            if let Some(value) = attr.value {
                cx.buf.push(super::js::escape_js_string(value).as_str());
            }
            cx.buf.push("\"");
        }
        PropFilter::None | PropFilter::Binding(_) => {
            return Err(EmitError::unsupported_at(
                Reason::UnsupportedBindingKind,
                component.span,
            ));
        }
    }
    cx.buf.push(")");
    Ok(true)
}

pub(super) fn array_children(component: &ComponentOp<'_>) -> bool {
    component.callee.children_policy().map_or_else(
        || {
            matches!(
                legacy_asset_name(component),
                Some("Teleport" | "teleport" | "KeepAlive" | "keep-alive")
            )
        },
        |policy| policy == vize_l2::op::ComponentChildren::Array,
    )
}

/// Existing template builtin policy belongs only to its explicit legacy role.
pub(super) fn legacy_asset_name<'a>(component: &ComponentOp<'a>) -> Option<&'a str> {
    match &component.callee {
        ComponentCallee::Asset(name) => Some(name),
        ComponentCallee::DirectValue(_, _)
        | ComponentCallee::ResolvedAssetSlots(_)
        | ComponentCallee::ResolvedAssetArray(_)
        | ComponentCallee::RuntimeValue(_, _)
        | ComponentCallee::FrameworkSelection(_) => None,
    }
}

pub(super) fn emit_resolved_tag<L: DomLinks>(cx: &mut EmitCx<'_, L>, name: &str) {
    cx.buf.use_helper(Helper::ResolveComponent);
    cx.buf.push_helper(Helper::ResolveComponent);
    cx.buf.push("(");
    cx.buf.push_string_literal(name);
    cx.buf.push(")");
}

pub(super) fn emit_runtime_tag<L: DomLinks>(cx: &mut EmitCx<'_, L>, value: ComponentRuntimeValue) {
    match value {
        ComponentRuntimeValue::Fragment => {
            cx.buf.use_fragment();
            cx.buf.push_helper(Helper::Fragment);
        }
    }
}

pub(super) fn always_dynamic_slots(component: &ComponentOp<'_>) -> bool {
    matches!(
        legacy_asset_name(component),
        Some("KeepAlive" | "keep-alive")
    )
}

pub(super) fn transition_slot_root(component: &ComponentOp<'_>) -> bool {
    matches!(
        legacy_asset_name(component),
        Some("BaseTransition" | "base-transition" | "Transition" | "transition")
    )
}

/// `has_only_static_nested_children` over meaningful kids: unused
/// static-props hoist for Teleport + static attrs + text/native kids,
/// not for KeepAlive wrapping a component.
pub(super) fn has_static_nested(region: &Region<'_>) -> bool {
    let mut any = false;
    for op in region.ops.iter() {
        if slots::is_whitespace_text(op) {
            continue;
        }
        any = true;
        if !is_static_nested(op) {
            return false;
        }
    }
    any
}

fn is_static_nested(op: &Op<'_>) -> bool {
    match op {
        Op::Text(_) | Op::Interpolation(_) => true,
        Op::Element(element) => {
            element.namespace == Namespace::Html
                && element.tag != "template"
                && element.bindings.is_empty()
                && element.attributes.iter().all(|attr| attr.name != "ref")
                && element.children.ops.iter().all(is_static_nested)
        }
        _ => false,
    }
}

pub(super) fn emit_array_children<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    children: &Region<'_>,
    compact: bool,
) -> Result<(), EmitError> {
    cx.buf.push("[");
    outlet::emit_fallback(
        cx,
        children,
        compact,
        outlet::FallbackTextMode::BuiltinArray,
    )?;
    cx.buf.push("]");
    Ok(())
}
