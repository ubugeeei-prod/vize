//! Dynamic-name `ui.on` (`@[event]`) emission.

use crate::targets::dom::artifact::buf::DomLinks;
use alloc::vec::Vec as StdVec;

use oxc_ast::ast::{BindingIdentifier, Expression, IdentifierReference};
use oxc_ast_visit::Visit;
use vize_ir_l2::expr::{ExprRef, JsExpr, OpaqueReason};
use vize_ir_l2::op::{DynamicName, OnOp};

use super::buf::Buf;
use super::js::{is_valid_js_identifier, js_expr_source};
use super::{EmitCx, EmitError, UnsupportedReason as Reason};

pub(super) fn is_dynamic_on_name(on: &OnOp<'_>) -> bool {
    matches!(on.name, Some(DynamicName::Dynamic(_)))
}

pub(super) fn admit(on: &OnOp<'_>) -> Result<(), EmitError> {
    if on.handler.is_some_and(|handler| handler.body().is_some()) {
        return Err(EmitError::unsupported_at(Reason::OnHandlerNotJs, on.span));
    }
    dynamic_name(on)?;
    match on.expression() {
        None | Some(ExprRef::Js(_)) => Ok(()),
        Some(ExprRef::Opaque(opaque)) if opaque.reason == OpaqueReason::MultiStatement => Ok(()),
        Some(expr) if super::js::parse_rejected_raw_js(&expr, false).is_some() => Ok(()),
        Some(expr) => Err(EmitError::unsupported_at(
            Reason::OnHandlerNotJs,
            expr.span(),
        )),
    }
}

pub(super) fn emit_pair<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    on: &OnOp<'_>,
    is_plain_element: bool,
) -> Result<(), EmitError> {
    let js = dynamic_name(on)?;
    cx.buf.use_to_handler_key();
    cx.buf.push("[");
    cx.buf.push(Buf::to_handler_key_alias());
    cx.buf.push("(");
    emit_key_source(cx, js)?;
    cx.buf.push(")]: ");
    emit_value(cx, on, is_plain_element)
}

pub(super) fn emit_value<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    on: &OnOp<'_>,
    is_plain_element: bool,
) -> Result<(), EmitError> {
    let classified = super::on::classify_dynamic_modifiers(on.modifiers.iter().copied());
    super::on::emit_wrapped_handler(cx, on, &classified, is_plain_element)
}

pub(super) fn forces_inline(on: &OnOp<'_>) -> bool {
    on.modifiers
        .iter()
        .any(|modifier| !matches!(*modifier, "capture" | "once" | "passive"))
}

fn dynamic_name<'a>(on: &'a OnOp<'a>) -> Result<&'a JsExpr<'a>, EmitError> {
    match on.name {
        Some(DynamicName::Dynamic(ExprRef::Js(js))) => Ok(js),
        Some(DynamicName::Dynamic(expr)) => {
            Err(EmitError::unsupported_at(Reason::OnNameNotJs, expr.span()))
        }
        Some(DynamicName::Static(_)) | None => {
            Err(EmitError::unsupported_at(Reason::OnNameNotStatic, on.span))
        }
    }
}

pub(super) fn emit_key_source<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    js: &JsExpr<'_>,
) -> Result<(), EmitError> {
    if cx.prefixing() {
        let text = cx.prefixed_dynamic_arg(js)?;
        // Only a `<script setup>` key goes through the expression writer.
        if L::RECORDING && cx.dynamic_arg_is_expression(js) {
            cx.push_expr(text.as_str(), js.span);
        } else {
            cx.buf.push(text.as_str());
        }
        return Ok(());
    }
    if matches!(js.ast, Expression::TemplateLiteral(_)) {
        emit_template_literal_key_source(cx, js);
        return Ok(());
    }
    let source = js_expr_source(js);
    let original = js.source;
    if let Some(local) = original.strip_prefix("_ctx.")
        && cx.is_scope_name(local)
    {
        cx.push_expr(local, js.span);
        return Ok(());
    }
    if cx.is_scope_name(original)
        || original.contains('.')
        || original.starts_with('_')
        || original.starts_with('$')
    {
        cx.push_expr(source.as_str(), js.span);
        return Ok(());
    }
    // A key the emitter scopes itself is spelled, not linked, as the
    // compatibility codegen spells it.
    if is_valid_js_identifier(original) {
        cx.buf.push("_ctx.");
    }
    cx.buf.push(source.as_str());
    Ok(())
}

fn emit_template_literal_key_source<L: DomLinks>(cx: &mut EmitCx<'_, L>, js: &JsExpr<'_>) {
    let prefixes = {
        let mut visitor = TemplateLiteralKeyPrefixer {
            cx,
            prefixes: StdVec::new(),
            local_vars: StdVec::new(),
        };
        visitor.visit_expression(js.ast);
        visitor.prefixes
    };
    cx.buf.push("(");
    emit_template_literal_prefixes(cx, js.source, prefixes);
    cx.buf.push(")");
}

struct TemplateLiteralKeyPrefixer<'a, 'cx, 'facts, L: DomLinks> {
    cx: &'cx EmitCx<'facts, L>,
    prefixes: StdVec<(usize, usize)>,
    local_vars: StdVec<&'a str>,
}

impl<'a, 'cx, 'facts, L: DomLinks> Visit<'a> for TemplateLiteralKeyPrefixer<'a, 'cx, 'facts, L> {
    fn visit_identifier_reference(&mut self, ident: &IdentifierReference<'a>) {
        let name = ident.name.as_str();
        if self.cx.is_scope_name(name)
            || self.local_vars.contains(&name)
            || is_global_key_name(name)
        {
            return;
        }
        self.prefixes
            .push((ident.span.start as usize, ident.span.end as usize));
    }

    fn visit_binding_identifier(&mut self, ident: &BindingIdentifier<'a>) {
        self.local_vars.push(ident.name.as_str());
    }
}

fn emit_template_literal_prefixes<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    source: &str,
    mut prefixes: StdVec<(usize, usize)>,
) {
    if prefixes.is_empty() {
        cx.buf.push(source);
        return;
    }
    prefixes.sort_unstable_by_key(|(start, _)| *start);
    let mut cursor = 0usize;
    for (start, end) in prefixes {
        let (Some(gap), Some(name)) = (source.get(cursor..start), source.get(start..end)) else {
            cx.buf.push(source);
            return;
        };
        cx.buf.push(gap);
        cx.buf.push("_ctx.");
        cx.buf.push(name);
        cursor = end;
    }
    cx.buf.push(source.get(cursor..).unwrap_or_default());
}

fn is_global_key_name(name: &str) -> bool {
    super::props_bind::is_global_key_name(name)
}
