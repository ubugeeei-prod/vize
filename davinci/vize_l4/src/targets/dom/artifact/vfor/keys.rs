//! `v-for` item `:key` sources and the keyed-fragment decision.

use crate::targets::dom::artifact::buf::DomLinks;
use vize_l0::String;
use vize_l2::op::{Attribute, BindingOp, Op};

use super::super::js::{escape_js_string, js_expr_source};
use super::super::prefix::Site;
use super::super::{EmitCx, EmitError};

pub(super) fn memo_item_key_js<L: DomLinks>(
    cx: &EmitCx<'_, L>,
    ops: &[Op<'_>],
) -> Result<Option<String>, EmitError> {
    match ops {
        [Op::Element(element)] => dynamic_item_key_js(cx, &element.bindings, true),
        [Op::Component(component)] => dynamic_item_key_js(cx, &component.bindings, true),
        _ => Ok(None),
    }
}

fn dynamic_item_key_js<L: DomLinks>(
    cx: &EmitCx<'_, L>,
    bindings: &[BindingOp<'_>],
    memo_comparison: bool,
) -> Result<Option<String>, EmitError> {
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
            return Ok(Some(if memo_comparison && !reference {
                vize_l0::cstr!("({source})")
            } else {
                source
            }));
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
    bindings: &[BindingOp<'_>],
    key: Option<&str>,
) {
    let Some(key) = key else {
        return;
    };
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
    if let Some(key) = dynamic_item_key_js(cx, bindings, false)? {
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
