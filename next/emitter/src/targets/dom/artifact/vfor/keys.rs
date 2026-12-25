//! `v-for` item `:key` sources and the keyed-fragment decision.

use crate::targets::dom::artifact::buf::DomLinks;
use vize_ir_l2::expr::ExprRef;
use vize_ir_l2::op::{Attribute, BindingOp, HostFor, Op};
use vize_shared_lib::String;

use super::super::js::{escape_js_string, js_expr_source};
use super::super::prefix::Site;
use super::super::{EmitCx, EmitError};

pub(super) fn emit_memo_key_compare<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    ops: &[Op<'_>],
) -> Result<(), EmitError> {
    let bindings = match ops {
        [Op::Element(element)] => &element.bindings,
        [Op::Component(component)] => &component.bindings,
        _ => return Ok(()),
    };
    for binding in bindings {
        if let BindingOp::Bind(bind) = binding
            && crate::targets::dom::artifact::props_bind::is_key_bind_name(bind)
        {
            let js = crate::targets::dom::artifact::props::js_value(bind)?;
            let source = if cx.prefixing() {
                cx.prefixed_js(js, Site::Expression)?
            } else {
                String::from(js_expr_source(js).as_str())
            };
            use oxc_ast::ast::{ChainElement, Expression};
            let reference = match js.ast.get_inner_expression() {
                Expression::Identifier(_)
                | Expression::StaticMemberExpression(_)
                | Expression::ComputedMemberExpression(_)
                | Expression::PrivateFieldExpression(_) => true,
                Expression::ChainExpression(chain) => matches!(
                    chain.expression,
                    ChainElement::StaticMemberExpression(_)
                        | ChainElement::ComputedMemberExpression(_)
                ),
                _ => false,
            };
            cx.buf.push("_cached.key === ");
            if !reference {
                cx.buf.push("(");
            }
            cx.push_node_expr(source.as_str(), js.source, js.span);
            if !reference {
                cx.buf.push(")");
            }
            cx.buf.push(" && ");
            return Ok(());
        }
    }
    Ok(())
}

fn dynamic_item_key_js<L: DomLinks>(
    cx: &EmitCx<'_, L>,
    bindings: &[BindingOp<'_>],
) -> Result<Option<String>, EmitError> {
    for binding in bindings {
        if let BindingOp::Bind(bind) = binding
            && crate::targets::dom::artifact::props_bind::is_key_bind_name(bind)
        {
            let js = crate::targets::dom::artifact::props::js_value(bind)?;
            if cx.prefixing() {
                return Ok(Some(cx.prefixed_js(js, Site::Expression)?));
            }
            return Ok(Some(String::from(js_expr_source(js).as_str())));
        }
    }
    Ok(None)
}

/// Note the authored range of a dynamic item key for the props object that
/// writes it.
#[cold]
#[inline(never)]
pub(super) fn note_item_key<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    host: Option<&HostFor<'_>>,
    bindings: &[BindingOp<'_>],
    key: Option<&str>,
) {
    let Some(key) = key else {
        return;
    };
    if let Some(ExprRef::Js(js)) = host.and_then(|host| host.key.as_ref()) {
        let span = cx.node_span(js.source, js.span);
        cx.buf.note(key, span);
        return;
    }
    for binding in bindings {
        if let BindingOp::Bind(bind) = binding
            && crate::targets::dom::artifact::props_bind::is_key_bind_name(bind)
            && let Ok(js) = crate::targets::dom::artifact::props::js_value(bind)
        {
            let span = cx.node_span(js.source, js.span);
            cx.buf.note(key, span);
            return;
        }
    }
}

pub(super) fn item_key_js<L: DomLinks>(
    cx: &EmitCx<'_, L>,
    attributes: &[Attribute<'_>],
    bindings: &[BindingOp<'_>],
) -> Result<Option<String>, EmitError> {
    if let Some(key) = dynamic_item_key_js(cx, bindings)? {
        return Ok(Some(key));
    }
    for attr in attributes {
        if attr.name == "key" {
            let mut out = String::from("\"");
            out.push_str(escape_js_string(attr.value.unwrap_or("")).as_str());
            out.push('"');
            return Ok(Some(out));
        }
    }
    Ok(None)
}

pub(in crate::targets::dom::artifact) fn has_dynamic_item_key(bindings: &[BindingOp<'_>]) -> bool {
    bindings.iter().any(|binding| {
        matches!(
            binding,
            BindingOp::Bind(bind) if crate::targets::dom::artifact::props_bind::is_key_bind_name(bind)
        )
    })
}
