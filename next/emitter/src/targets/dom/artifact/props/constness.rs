//! What the codegen reads a bind value or handler *as*: whether it is a
//! runtime constant, and the text it prints. Split out of `props.rs` to
//! keep both files inside the source budget.

use vize_shared_lib::String;

use super::super::js::js_expr_source;
use super::super::props_value::bind_value;
use super::static_expr::is_static_bound_expr;
use super::ts_view::ts_view;

/// `is_const_handler`: the handler text the codegen reads is a lone
/// constant binding name. A padded value is a compound expression in Vue,
/// which is never constant.
pub(in crate::targets::dom::artifact) fn handler_is_constant(
    file: &str,
    on: &vize_ir_l2::op::OnOp<'_>,
    is_ts: bool,
    constant: &dyn Fn(&str) -> bool,
) -> bool {
    let Some(handler) = on.expression() else {
        return false;
    };
    let source = match handler {
        vize_ir_l2::expr::ExprRef::Js(js) => js.source,
        vize_ir_l2::expr::ExprRef::Opaque(opaque) => opaque.source,
        vize_ir_l2::expr::ExprRef::Foreign(_) | vize_ir_l2::expr::ExprRef::Filter(_) => {
            return false;
        }
    };
    let content = super::super::prefix::node_content(file, source, handler.span());
    if is_ts && let vize_ir_l2::expr::ExprRef::Js(js) = handler {
        let proven_js =
            content.offset.is_some() && super::super::prefix::retained_expression_is_js(js);
        let erased = super::super::prefix::shared_erasure(content.text.as_str(), proven_js);
        if erased.as_str() != content.text.as_str() {
            return constant(erased.as_str());
        }
    }
    content.text.as_str() == source && constant(source)
}

/// `is_static_bound_expression` over the value the shipped codegen sees:
/// under `is_ts` the transform has already erased the types, so a
/// `{ … } as const` object is a *static* literal by the time the patch
/// flags and the hoist decisions read it.
pub(in crate::targets::dom::artifact) fn bind_value_is_static_patchless(
    bind: &vize_ir_l2::op::BindOp<'_>,
    is_ts: bool,
) -> bool {
    match bind_value(bind) {
        Ok(value) => value.js().is_some_and(|js| match ts_view(js, is_ts) {
            Some(view) => view.is_static(),
            None => is_static_bound_expr(js.ast),
        }),
        Err(_) => false,
    }
}

/// The bind value's text the way the shipped codegen writes it: the
/// authored source, or its type-erased spelling under `is_ts`.
pub(in crate::targets::dom::artifact) fn bind_value_text(
    js: &vize_ir_l2::expr::JsExpr<'_>,
    is_ts: bool,
) -> String {
    match ts_view(js, is_ts) {
        Some(view) => view.into_text(),
        None => String::from(js_expr_source(js).as_str()),
    }
}
