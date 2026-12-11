//! Object-spread generation for Babel JSX compatibility.

use crate::{PropNode, RuntimeHelper};

use super::super::context::CodegenContext;
use super::generate::generate_props_object;
use super::generate_vbind_object_exp;
use super::scan::PropsScan;

/// Emit the `mergeProps: false` path, preserving JavaScript spread semantics.
/// Only Babel-compatible JSX takes it, so it stays out of the SFC props path.
#[cold]
#[inline(never)]
pub(super) fn generate_without_merge_props(
    ctx: &mut CodegenContext,
    props: &[PropNode<'_>],
    scope_id: Option<&str>,
    scan: &PropsScan<'_>,
) {
    // Babel leaves a lone JSX spread as the props expression itself. Once
    // another visible prop participates, it emits one object literal with
    // spread members in authored order instead of calling `mergeProps`.
    if scope_id.is_none()
        && scan.has_vbind_obj
        && !scan.has_von_obj
        && !scan.has_other
        && scan.visible_count(false) == 1
    {
        generate_vbind_object_exp(ctx, props);
    } else {
        // Babel hands the resolved object to `createVNode`, which normalizes a
        // truthy non-string class once JavaScript has applied spread order.
        // Native elements use the element factories, which do not normalize.
        let normalize = ctx.jsx_class
            && ctx.props_is_plain_element
            && ctx.vnode_factory.is_none()
            && scan.has_vbind_obj;
        if normalize {
            ctx.use_helper(RuntimeHelper::NormalizeProps);
            ctx.push(ctx.helper(RuntimeHelper::NormalizeProps));
            ctx.push("(");
        }
        generate_props_object(ctx, props, false, scan);
        if normalize {
            ctx.push(")");
        }
    }
}
