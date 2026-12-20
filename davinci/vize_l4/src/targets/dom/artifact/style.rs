//! Static style-attribute serialization used by dynamic `:style` merges.

use crate::targets::dom::artifact::buf::DomLinks;
use alloc::vec::Vec;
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
    let mut emitted = 0usize;
    if cx.boolean_bare_attrs {
        for_each_tsrx_declaration(value, |declaration| {
            emit_declaration(cx, declaration, &mut emitted);
        });
    } else {
        // Preserve the existing Vue declaration splitter.
        let mut depth = 0i32;
        let mut start = 0usize;
        for (i, ch) in value.char_indices() {
            match ch {
                '(' => depth += 1,
                ')' if depth > 0 => depth -= 1,
                ';' if depth == 0 => {
                    emit_declaration(cx, value.get(start..i).unwrap_or_default(), &mut emitted);
                    start = i + 1;
                }
                _ => {}
            }
        }
        emit_declaration(cx, value.get(start..).unwrap_or_default(), &mut emitted);
    }
    cx.buf.push("}");
}

// Scan decoded CSS component values without normalizing the authored value.
// In an unquoted URL, even a literal slash-star is part of the URL token.
fn for_each_tsrx_declaration(value: &str, mut emit: impl FnMut(&str)) {
    let mut input = value.char_indices().peekable();
    let mut closers = Vec::new();
    let mut start = 0;
    let mut skip_until = 0;
    let mut leading = true;
    let mut quote = None;
    let mut url = false;
    let mut previous = None;
    while let Some((i, ch)) = input.next() {
        if i < skip_until {
            continue;
        }
        let prev = previous.replace(ch);
        if ch == '\\' {
            leading = false;
            input.next();
            continue;
        }
        if let Some(delimiter) = quote {
            if ch == delimiter {
                quote = None;
            }
            continue;
        }
        if url {
            if ch == ')' {
                url = false;
            }
            continue;
        }
        if let Some(comment) = value.get(i..).and_then(|rest| rest.strip_prefix("/*")) {
            skip_until = comment.find("*/").map_or(value.len(), |end| i + end + 4);
            if leading {
                start = skip_until;
            }
            continue;
        }
        if leading && matches!(ch, ' ' | '\t' | '\n' | '\r' | '\u{000c}') {
            continue;
        }
        leading = false;
        if matches!(ch, 'u' | 'U')
            && !prev.is_some_and(css_name_char)
            && let Some(rest) = value.get(i..)
            && rest
                .get(..4)
                .is_some_and(|prefix| prefix.eq_ignore_ascii_case("url("))
            && !rest
                .get(4..)
                .unwrap_or_default()
                .trim_start_matches([' ', '\t', '\n', '\r', '\u{000c}'])
                .starts_with(['\'', '"'])
        {
            url = true;
            skip_until = i + 4;
            continue;
        }
        match ch {
            '\'' | '"' => quote = Some(ch),
            '(' => closers.push(')'),
            '[' => closers.push(']'),
            '{' => closers.push('}'),
            ')' | ']' | '}' if closers.last() == Some(&ch) => {
                closers.pop();
            }
            ';' if closers.is_empty() => {
                emit(value.get(start..i).unwrap_or_default());
                start = i + 1;
                leading = true;
            }
            _ => {}
        }
    }
    emit(value.get(start..).unwrap_or_default());
}

fn css_name_char(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '\\') || !ch.is_ascii()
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
