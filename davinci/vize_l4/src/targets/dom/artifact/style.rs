//! Static style-attribute serialization used by dynamic `:style` merges.

use crate::targets::dom::artifact::buf::DomLinks;
use oxc_ast::ast::{
    ArrayExpressionElement, Expression, IdentifierReference, ObjectPropertyKind, PropertyKey,
};
use oxc_ast_visit::Visit;
use vize_l2::expr::JsExpr;
use vize_l2::op::{Attribute, BindOp};

use super::buf::Buf;
use super::js::{escape_decoded_js_string, escape_js_string, js_expr_source};
use super::props_value::{BindValue, authored_value_padding};
use super::{EmitCx, EmitError};

pub(super) fn bind_skips_normalize(
    raw_name: &str,
    is_plain_element: bool,
    has_static_style: bool,
    value: &BindValue<'_>,
    scope: &super::prefix::PrefixScope<'_>,
) -> bool {
    if raw_name != "style" {
        return false;
    }
    // The retained AST accepts TS assertions even when the shipped JS lane
    // does not strip them. In that lane `as StyleValue` stays dynamic.
    if !scope.is_ts()
        && value
            .js()
            .is_some_and(|js| super::on_typed::uses_ts_only_syntax(js.ast))
    {
        return false;
    }
    let static_value = static_bind_value(value) || legacy_static_style_object(value);
    // A constant binding can omit the helper only when it stands alone.
    // Merging a static attribute creates an array, which the optimized DOM
    // element helpers require us to normalize before the runtime patches it.
    let constant_value = !static_value && constant_bind_value(value, scope);
    if !is_plain_element {
        return static_value || constant_value;
    }
    !has_static_style && (static_value || constant_value)
}

fn static_bind_value(value: &BindValue<'_>) -> bool {
    value.js().is_some_and(|js| static_expression(js.ast))
}

/// The shipped gate is `is_constant_simple_expression`, not a literal
/// check: a `:style` naming a constant script binding never changes, so
/// the codegen skips `normalizeStyle` for it too.
fn constant_bind_value(value: &BindValue<'_>, scope: &super::prefix::PrefixScope<'_>) -> bool {
    value
        .js()
        .is_some_and(|js| super::constant_expr::is_constant_expression(js.ast, scope))
}

pub(super) fn legacy_static_style_object(value: &BindValue<'_>) -> bool {
    value
        .js()
        .is_some_and(|js| legacy_static_style_object_expr(js.ast, js.source))
}

fn legacy_static_style_object_expr(expr: &Expression<'_>, source: &str) -> bool {
    let Expression::ObjectExpression(object) = unwrap_static_expression(expr) else {
        return false;
    };
    object.properties.iter().all(|property| {
        let ObjectPropertyKind::ObjectProperty(property) = property else {
            return false;
        };
        legacy_static_style_key(&property.key, property.computed)
            && legacy_static_style_value(&property.value, source)
    })
}

fn legacy_static_style_value(expr: &Expression<'_>, source: &str) -> bool {
    static_expression(expr) || legacy_global_constant_expr(expr, source)
}

fn legacy_global_constant_expr(expr: &Expression<'_>, source: &str) -> bool {
    if source.contains("_ctx.")
        || source.contains("$setup.")
        || source.contains("__props.")
        || source.contains("$props.")
    {
        return false;
    }
    let mut walk = LegacyGlobalConstWalk { dynamic: false };
    walk.visit_expression(expr);
    !walk.dynamic
}

struct LegacyGlobalConstWalk {
    dynamic: bool,
}

impl<'a> Visit<'a> for LegacyGlobalConstWalk {
    fn visit_identifier_reference(&mut self, ident: &IdentifierReference<'a>) {
        if !super::prefix::is_constant_global(ident.name.as_str()) {
            self.dynamic = true;
        }
    }
}

fn static_expression(expr: &Expression<'_>) -> bool {
    match unwrap_static_expression(expr) {
        Expression::StringLiteral(_)
        | Expression::BooleanLiteral(_)
        | Expression::NullLiteral(_)
        | Expression::NumericLiteral(_)
        | Expression::BigIntLiteral(_)
        | Expression::RegExpLiteral(_) => true,
        Expression::TemplateLiteral(template) => template.expressions.is_empty(),
        Expression::UnaryExpression(unary) => static_expression(&unary.argument),
        Expression::ArrayExpression(array) => array.elements.iter().all(static_array_element),
        Expression::ObjectExpression(object) => object.properties.iter().all(|property| {
            let ObjectPropertyKind::ObjectProperty(property) = property else {
                return false;
            };
            legacy_static_style_key(&property.key, property.computed)
                && static_expression(&property.value)
        }),
        _ => false,
    }
}

fn legacy_static_style_key(key: &PropertyKey<'_>, computed: bool) -> bool {
    if !computed {
        return true;
    }
    match key {
        PropertyKey::StringLiteral(_) => true,
        PropertyKey::TemplateLiteral(template) => template.expressions.is_empty(),
        _ => false,
    }
}

fn static_array_element(element: &ArrayExpressionElement<'_>) -> bool {
    match element {
        ArrayExpressionElement::SpreadElement(_) => false,
        ArrayExpressionElement::Elision(_) => true,
        _ => element.as_expression().is_some_and(static_expression),
    }
}

fn unwrap_static_expression<'a>(mut expr: &'a Expression<'a>) -> &'a Expression<'a> {
    loop {
        match expr {
            Expression::ParenthesizedExpression(paren) => expr = &paren.expression,
            Expression::TSAsExpression(assertion) => expr = &assertion.expression,
            Expression::TSSatisfiesExpression(assertion) => expr = &assertion.expression,
            Expression::TSTypeAssertion(assertion) => expr = &assertion.expression,
            Expression::TSNonNullExpression(assertion) => expr = &assertion.expression,
            _ => return expr,
        }
    }
}

pub(super) fn emit_style_value<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    static_style: Option<(&Attribute<'_>, &str)>,
    bind: &BindOp<'_>,
    js: &JsExpr<'_>,
    skip_normalize: bool,
) -> Result<(), EmitError> {
    let wrap = !skip_normalize;
    if wrap {
        cx.buf.use_normalize_style();
        cx.buf.push(Buf::normalize_style_alias());
        cx.buf.push("(");
    }
    if let Some((attr, value)) = static_style {
        // The TSRX lane retains authored attributes; Vue lowering already
        // decodes its style values. Decode before splitting CSS declarations.
        let decoded = (cx.boolean_bare_attrs && value.contains('&'))
            .then(|| super::decode_html_attribute_entities(value));
        let value = decoded.as_deref().unwrap_or(value);
        let before = attr.span.start <= bind.span.start;
        cx.buf.push("[");
        if before {
            emit_static_style_object(cx, value);
            cx.buf.push(", ");
            emit_bound_style_source(cx, bind, js)?;
        } else {
            emit_bound_style_source(cx, bind, js)?;
            cx.buf.push(", ");
            emit_static_style_object(cx, value);
        }
        cx.buf.push("]");
    } else {
        emit_bound_style_source(cx, bind, js)?;
    }
    if wrap {
        cx.buf.push(")");
    }
    Ok(())
}

fn emit_bound_style_source<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    bind: &BindOp<'_>,
    js: &JsExpr<'_>,
) -> Result<(), EmitError> {
    if cx.prefixing() {
        let text = cx.prefixed_bind_js(js)?;
        cx.push_node_expr(text.as_str(), js.source, js.span);
        return Ok(());
    }
    let source = js_expr_source(js);
    if let Some((leading, trailing)) =
        authored_value_padding(cx.source, bind, source.as_str(), js.span)
    {
        cx.push_padded_expr(leading, source.as_str(), trailing, js.span);
    } else {
        cx.push_expr(source.as_str(), js.span);
    }
    Ok(())
}

fn emit_static_style_object<L: DomLinks>(cx: &mut EmitCx<'_, L>, value: &str) {
    cx.buf.push("{");
    let mut depth = 0i32;
    let mut quote = None;
    let mut comment_end = 0;
    let mut escaped = false;
    let mut start = 0usize;
    let mut emitted = 0usize;
    for (i, ch) in value.char_indices() {
        // Keep the established Vue path unchanged; TSRX values are decoded
        // HTML attributes, including any CSS quotes and separators.
        if cx.boolean_bare_attrs {
            if escaped {
                escaped = false;
                continue;
            }
            if ch == '\\' {
                escaped = true;
                continue;
            }
            if let Some(delimiter) = quote {
                if ch == delimiter {
                    quote = None;
                }
                continue;
            }
            if i < comment_end {
                continue;
            }
            if ch == '/'
                && let Some(comment) = value.get(i..).and_then(|rest| rest.strip_prefix("/*"))
            {
                // Skip the comment while scanning; keep the original bytes
                // when writing the declaration.
                comment_end = comment.find("*/").map_or(value.len(), |end| i + end + 4);
                continue;
            }
            if matches!(ch, '\'' | '"') {
                quote = Some(ch);
                continue;
            }
        }
        match ch {
            '(' => depth += 1,
            ')' if depth > 0 => depth -= 1,
            ';' if depth == 0 => {
                emit_declaration(cx, value.get(start..i).unwrap_or_default(), &mut emitted);
                start = i + ch.len_utf8();
            }
            _ => {}
        }
    }
    emit_declaration(cx, value.get(start..).unwrap_or_default(), &mut emitted);
    cx.buf.push("}");
}

fn emit_declaration<L: DomLinks>(cx: &mut EmitCx<'_, L>, declaration: &str, emitted: &mut usize) {
    let declaration = declaration.trim();
    if declaration.is_empty() {
        return;
    }
    let Some((key, value)) = declaration.split_once(':') else {
        return;
    };
    if *emitted > 0 {
        cx.buf.push(",");
    }
    *emitted += 1;
    cx.buf.push("\"");
    let escape = if cx.boolean_bare_attrs {
        escape_decoded_js_string
    } else {
        escape_js_string
    };
    cx.buf.push(escape(key.trim()).as_str());
    cx.buf.push("\":\"");
    cx.buf.push(escape(value.trim()).as_str());
    cx.buf.push("\"");
}
