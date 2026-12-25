//! Native element v-for item wrappers.

use crate::targets::dom::artifact::buf::DomLinks;
use vize_ir_l2::op::{BindingOp, DynamicName, ElementOp};
use vize_shared_lib::id::NodeId;

use super::buf::Buf;
use super::props_static::PropHoistPosition;
use super::{EmitCx, EmitError, directive, vnode};

pub(super) fn emit_element<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    element: &ElementOp<'_>,
    id: Option<NodeId>,
    stable: bool,
    key: Option<&str>,
) -> Result<(), EmitError> {
    register_props_hoist(cx, element, id)?;
    super::memo::emit_cached(cx, &element.bindings, |cx| {
        if stable && !requires_block(element) {
            return directive::wrap_element(cx, element, |cx| {
                cx.buf.use_create_element_vnode();
                cx.with_static_vnode_hoist(true, |cx| {
                    vnode::emit_call(
                        cx,
                        element,
                        false,
                        key,
                        (false, id, PropHoistPosition::Nested),
                        true,
                        false,
                    )
                })
            });
        }
        emit_block(cx, element, key, id)
    })
}

fn emit_block<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    element: &ElementOp<'_>,
    key: Option<&str>,
    id: Option<NodeId>,
) -> Result<(), EmitError> {
    directive::wrap_element(cx, element, |cx| {
        cx.use_open_block();
        cx.use_element_block();
        cx.buf.push("(");
        if !cx.untracked_children {
            cx.buf.push(Buf::open_block_alias());
            cx.buf.push("(), ");
        }
        cx.with_static_vnode_hoist(true, |cx| {
            vnode::emit_call(
                cx,
                element,
                true,
                key,
                (false, id, PropHoistPosition::Nested),
                true,
                false,
            )
        })?;
        cx.buf.push(")");
        Ok(())
    })
}

/// Vue's `isBlockRequired`: a custom directive, or a `@vue:before-update`
/// hook, on an element with children runs `beforeUpdate` before its
/// children patch only when the element owns their block.
fn requires_block(element: &ElementOp<'_>) -> bool {
    !element.children.ops.is_empty()
        && element.bindings.iter().any(|binding| match binding {
            BindingOp::On(on) => matches!(
                on.name,
                Some(DynamicName::Static(
                    "vue:before-update" | "vue:beforeUpdate"
                ))
            ),
            binding => directive::is_custom(binding),
        })
}

fn register_props_hoist<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    element: &ElementOp<'_>,
    id: Option<NodeId>,
) -> Result<(), EmitError> {
    if cx.conditional_v_for_item {
        return Ok(());
    }
    if !super::props_static::should_hoist(cx, id, PropHoistPosition::ForItem)
        && !super::props_static::has_legacy_global_for_item_key(&element.bindings)
    {
        return Ok(());
    }
    if let Some(props) =
        super::props_static::for_item_hoist_props(&element.attributes, &element.bindings, cx.is_ts)?
    {
        let _ = cx.buf.push_hoist(props);
    }
    Ok(())
}
