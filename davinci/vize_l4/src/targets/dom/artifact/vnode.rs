//! Static native HTML element / children emission.

mod array_child;
mod checks;

use crate::targets::dom::artifact::buf::DomLinks;
pub(super) use array_child::{emit_array_child, emit_branch_root_element};
use vize_l0::id::NodeId;
use vize_l2::op::ElementOp;

use super::buf::Buf;
mod slot_child_props;

use slot_child_props::scoped_for_slot_component_slot_child_props;

use super::children::children_need_text_flag;
use super::directive;
use super::flag::emit_patch_flag;
use super::namespace;
use super::patch::apply_static_ref_patch;
use super::props::{BindPropsOptions, admit_element_bindings, emit_bind_props};
use super::props_dynamic::emit_dynamic_props;
use super::props_static::PropHoistPosition;
use super::vnode_children::emit_children;
use super::{EmitCx, EmitError};
use checks::{
    direct_static_children_hoisted, has_cloak, has_dynamic_key_binding,
    has_interpolation_descendant, has_prop_bindings,
};

pub(super) fn emit_unique_element<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    element: &ElementOp<'_>,
    id: Option<NodeId>,
) -> Result<(), EmitError> {
    if super::once::has(&element.bindings) {
        return super::once::emit_element(cx, element, None, false);
    }
    super::memo::emit_cached(cx, &element.bindings, |cx| {
        directive::wrap_element(cx, element, |cx| {
            cx.use_open_block();
            cx.use_element_block();
            cx.buf.push_mapped("(", element.span.start);
            if !cx.untracked_children {
                cx.buf.push(Buf::open_block_alias());
                cx.buf.push("(), ");
            }
            emit_call(
                cx,
                element,
                true,
                None,
                (true, id, PropHoistPosition::Root),
                false,
                false,
            )?;
            cx.buf.push(")");
            Ok(())
        })
    })
}

fn emit_block<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    element: &ElementOp<'_>,
    if_key: Option<&str>,
    for_item: bool,
    hoist: (bool, Option<NodeId>, PropHoistPosition),
) -> Result<(), EmitError> {
    directive::wrap_element(cx, element, |cx| {
        cx.use_open_block();
        cx.use_element_block();
        cx.buf.push_mapped("(", element.span.start);
        if !cx.untracked_children {
            cx.buf.push(Buf::open_block_alias());
            cx.buf.push("(), ");
        }
        emit_call(cx, element, true, if_key, hoist, for_item, false)?;
        cx.buf.push(")");
        Ok(())
    })
}

pub(super) fn emit_fragment_element<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    element: &ElementOp<'_>,
    id: Option<NodeId>,
) -> Result<(), EmitError> {
    if super::once::has(&element.bindings) {
        return super::once::emit_element(cx, element, None, false);
    }
    if namespace::crosses_boundary(cx, element, direct_static_children_hoisted(cx, element, id)) {
        return super::memo::emit_cached(cx, &element.bindings, |cx| {
            emit_block(
                cx,
                element,
                None,
                false,
                (true, id, PropHoistPosition::Root),
            )
        });
    }
    if has_dynamic_key_binding(element) {
        return emit_nested_block(cx, element, id);
    }
    super::memo::emit_cached(cx, &element.bindings, |cx| {
        directive::wrap_element(cx, element, |cx| {
            cx.buf.use_create_element_vnode();
            emit_call(
                cx,
                element,
                false,
                None,
                (true, id, PropHoistPosition::Root),
                false,
                false,
            )
        })
    })
}

fn emit_nested<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    element: &ElementOp<'_>,
    id: Option<NodeId>,
) -> Result<(), EmitError> {
    if super::once::has(&element.bindings) {
        return super::once::emit_element(cx, element, None, false);
    }
    if namespace::crosses_boundary(cx, element, direct_static_children_hoisted(cx, element, id)) {
        return emit_nested_block(cx, element, id);
    }
    if has_dynamic_key_binding(element) {
        return emit_nested_block(cx, element, id);
    }
    super::memo::emit_cached(cx, &element.bindings, |cx| {
        directive::wrap_element(cx, element, |cx| {
            cx.buf.use_create_element_vnode();
            emit_call(
                cx,
                element,
                false,
                None,
                (true, id, PropHoistPosition::Nested),
                false,
                false,
            )
        })
    })
}

fn emit_nested_block<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    element: &ElementOp<'_>,
    id: Option<NodeId>,
) -> Result<(), EmitError> {
    super::memo::emit_cached(cx, &element.bindings, |cx| {
        emit_block(
            cx,
            element,
            None,
            false,
            (true, id, PropHoistPosition::Nested),
        )
    })
}

pub(super) fn emit_if_branch_element<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    element: &ElementOp<'_>,
    key: &str,
    id: Option<NodeId>,
) -> Result<(), EmitError> {
    emit_block(
        cx,
        element,
        Some(key),
        false,
        (true, id, PropHoistPosition::Nested),
    )
}

pub(super) fn emit_call<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    element: &ElementOp<'_>,
    block: bool,
    if_key: Option<&str>,
    hoist: (bool, Option<NodeId>, PropHoistPosition),
    for_item: bool,
    once: bool,
) -> Result<(), EmitError> {
    admit_element_bindings(&element.attributes, &element.bindings)?;
    let slot_branch_root = core::mem::take(&mut cx.slot_if_branch_root);
    let (allow_hoist, id, prop_hoist) = hoist;
    if matches!(prop_hoist, PropHoistPosition::Root) && cx.hoist_static && cx.scope.inline() {
        super::props_object::check_hoist_gap(&element.attributes, &element.bindings)?;
    }
    let alias = if block {
        cx.element_block_alias()
    } else {
        Buf::create_element_vnode_alias()
    };
    cx.buf.push(alias);
    cx.buf.push("(\"");
    cx.buf.push_linked(
        element.tag,
        crate::targets::dom::artifact::links::tag_span(element.span, element.tag),
    );
    cx.buf.push("\"");
    let has_children = !element.children.ops.is_empty();
    let hoist_static_children = super::vnode_static::should_hoist_static_children(
        cx,
        element,
        id,
        allow_hoist,
        (if_key.is_some() || slot_branch_root) && !for_item,
        for_item,
    );
    let has_memo = super::memo::has(&element.bindings);
    let memo_block = block && has_memo && !(if_key.is_some() && !for_item);
    let force_array_children = once
        || memo_block
        || (directive::has_custom(&element.bindings) && allow_hoist && block && if_key.is_none());
    let cache_static_children = allow_hoist
        && cx.static_cache
        && !hoist_static_children
        && !force_array_children
        && !for_item
        && !cx.in_v_for
        && cx.slot_param_depth == 0;
    let has_binds = has_prop_bindings(&element.bindings);
    let conditional_v_for_dynamic_text = cx.conditional_v_for_item
        && matches!(prop_hoist, PropHoistPosition::Nested)
        && has_interpolation_descendant(element);
    let should_hoist_props = super::props_static::should_hoist(cx, id, prop_hoist)
        || scoped_for_slot_component_slot_child_props(cx, element, prop_hoist);
    let hoisted_props = if allow_hoist
        && if_key.is_none()
        // A conditional named-slot branch does not enter the shipped hoist
        // walk at its first child, even when that child's props are static.
        && !slot_branch_root
        && !conditional_v_for_dynamic_text
        && should_hoist_props
    {
        super::props_static::root_hoist_props(
            &element.attributes,
            &element.bindings,
            cx.is_ts,
            cx.scope_id,
        )?
    } else {
        None
    };
    let mut patch = cx.materialize_patch_facts(id, &element.bindings, false, if_key, for_item);
    let text_flag = !once && !memo_block && children_need_text_flag(cx, &element.children);
    let mut flag = patch.flag;
    if text_flag {
        flag |= 1;
    }
    apply_static_ref_patch(&element.attributes, &mut flag);
    if for_item {
        flag &= !512;
    }
    if memo_block {
        flag = 0;
    }
    if cx.lazy_render_children {
        // Host JS may change any returned VNode prop before Vue receives it.
        flag = 0;
        patch.dynamic_props.clear();
    }
    // A hoisted props object only makes the props static. Dynamic text still
    // needs TEXT so Vue's block patcher revisits the element (#10168).
    let emit_flag = flag != 0;
    let empty_runtime_for = for_item
        && (directive::has_runtime(&element.bindings)
            || has_cloak(&element.bindings)
            || super::once::has(&element.bindings))
        && !has_binds
        && element.attributes.is_empty()
        && if_key.is_none();
    if let Some(hoisted_props) = hoisted_props {
        let props_alias = cx.buf.hoist_root_props(hoisted_props);
        cx.buf.push(", ");
        cx.buf.push(props_alias.as_str());
    } else if if_key.is_some() || has_binds {
        cx.buf.push(", ");
        emit_bind_props(
            cx,
            &element.attributes,
            &element.bindings,
            BindPropsOptions {
                if_key,
                selector: Default::default(),
                for_item,
                is_plain_element: true,
                force_multiline: false,
            },
        )?;
    } else if !element.attributes.is_empty() {
        cx.buf.push(", ");
        // The compatibility codegen writes a loop item's static props
        // without links.
        let quiet = cx.buf.set_quiet_static(for_item);
        super::props_static::emit_inline(cx, element.attributes.iter(), false);
        cx.buf.set_quiet_static(quiet);
    } else if let Some(scope_id) = cx
        .scope_id_here()
        .filter(|_| cx.in_v_for || cx.lazy_render_children)
    {
        cx.buf.push(", ");
        let props = super::hoist::compact_props_object(element.attributes.iter(), Some(scope_id));
        cx.buf.push(props.as_str());
    } else if empty_runtime_for {
        cx.buf.push(", { }");
    } else if has_children || emit_flag {
        cx.buf.push(", null");
    }
    if has_children {
        cx.buf.push(", ");
        let template_if_branch_root = cx.template_if_branch_root;
        namespace::with_child(cx, element, |cx| {
            let previous_template_if_branch_root = cx.template_if_branch_root;
            let previous_suppress_template_for_child_key = cx.suppress_template_for_child_key;
            if template_if_branch_root {
                cx.template_if_branch_root = false;
            }
            if previous_suppress_template_for_child_key {
                cx.suppress_template_for_child_key = false;
            }
            let result = emit_children(
                cx,
                &element.children,
                force_array_children,
                hoist_static_children,
                cache_static_children,
            );
            cx.template_if_branch_root = previous_template_if_branch_root;
            cx.suppress_template_for_child_key = previous_suppress_template_for_child_key;
            result
        })?;
    } else if emit_flag {
        cx.buf.push(", null");
    }
    if emit_flag {
        emit_patch_flag(cx, flag);
    }
    let suppress_memo_for_item_dynamic_props = memo_block && cx.skip_memo && for_item;
    if !suppress_memo_for_item_dynamic_props {
        emit_dynamic_props(cx, &patch.dynamic_props);
    }
    cx.buf.push(")");
    Ok(())
}
