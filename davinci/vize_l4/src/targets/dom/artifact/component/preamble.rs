//! Component asset preamble collection and emission.

use crate::targets::dom::artifact::buf::DomLinks;
use alloc::vec::Vec as StdVec;

use vize_l2::op::{ComponentOp, Region};

use super::{EmitCx, builtin};
use vize_l2::op::vue::asset_identifier;

/// Record `component` as a `resolveComponent` asset, in `generate_assets`
/// order: first occurrence wins, reserved and dynamic tags never resolve.
///
/// The one home of the rule. The emitter applies it inside the helper
/// preference walk (`helper_preference`), after the component's children,
/// so the preamble costs no walk of its own.
pub(in crate::targets::dom::artifact) fn note<'a>(
    component: &ComponentOp<'a>,
    source: &str,
    names: &mut StdVec<&'a str>,
) {
    let Some(name) = builtin::legacy_asset_name(component) else {
        return;
    };
    if !builtin::is_reserved_name(component, source) && !names.contains(&name) {
        names.push(name);
    }
}

/// `generate_assets` over the components: tags that resolve to a script
/// binding are skipped (they are pushed as `$setup["Name"]` at the call).
/// Returns whether any `resolveComponent` line was written.
pub(in crate::targets::dom::artifact) fn emit_resolves<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    names: &[&str],
) -> bool {
    let mut resolved = false;
    for name in names {
        if super::binding::resolves(cx, name) {
            continue;
        }
        if !resolved {
            cx.buf.use_resolve_component();
            resolved = true;
        }
        cx.buf.push("const ");
        cx.buf.push(asset_identifier("component", name).as_str());
        cx.buf.push(" = ");
        cx.buf
            .push_helper(crate::targets::dom::artifact::helper::Helper::ResolveComponent);
        cx.buf.push("(");
        cx.buf.push_string_literal(name);
        if cx
            .component_name
            .is_some_and(|own| is_self_reference(name, own))
        {
            cx.buf.push(", true");
        }
        cx.buf.push(")");
        cx.buf.newline();
    }
    resolved
}

/// [`emit_resolves`], each name's contents linked to the first element
/// authored with that exact tag under `root`.
pub(in crate::targets::dom::artifact) fn emit_resolves_linked<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    names: &[&str],
    root: &Region<'_>,
) -> bool {
    let mut resolved = false;
    for name in names {
        if super::binding::resolves(cx, name) {
            continue;
        }
        if !resolved {
            cx.buf.use_resolve_component();
            resolved = true;
        }
        cx.buf.push("const ");
        cx.buf.push(asset_identifier("component", name).as_str());
        cx.buf.push(" = ");
        cx.buf
            .push_helper(crate::targets::dom::artifact::helper::Helper::ResolveComponent);
        cx.buf.push("(");
        push_linked_name(cx, name, root);
        if cx
            .component_name
            .is_some_and(|own| is_self_reference(name, own))
        {
            cx.buf.push(", true");
        }
        cx.buf.push(")");
        cx.buf.newline();
    }
    resolved
}

/// The resolved name's string literal, its contents linked to the first
/// element authored with that exact tag.
fn push_linked_name<L: DomLinks>(cx: &mut EmitCx<'_, L>, name: &str, root: &Region<'_>) {
    let at = cx.buf.code.len();
    cx.buf.push_string_literal(name);
    let end = cx.buf.code.len();
    if let Some(span) = crate::targets::dom::artifact::links::first_tag_span(root, name) {
        cx.link_written(at + 1, end.saturating_sub(1), span, None);
    }
}

/// `is_self_component_reference`: the tag verbatim, or its PascalCased
/// spelling, equals the component's own name.
fn is_self_reference(component: &str, own: &str) -> bool {
    if component == own {
        return true;
    }
    vize_l0::capitalize(&vize_l0::camelize(component))
        == vize_l0::capitalize(&vize_l0::camelize(own))
}
