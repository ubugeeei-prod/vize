//! Retained-AST fast path for the vapor expression resolver (Davinci P1-7).
//!
//! The string resolver parses `(expr)` using the template's authored dialect.
//! The retained parse (P1-5) uses TS with the unambiguous module goal, so
//! `vize_atelier_core::retained::js_module_compatible` conservatively rejects
//! dialect-sensitive expressions. Those use the string resolver instead;
//! JavaScript comparisons must never acquire a generic call's receiver.
//!
//! Span note: the legacy wrapper shifts identifier spans by one, undone via
//! `apply_rewrites(.., offset: 1)`; the retained AST is content-relative, so
//! the same rewrites apply at the leading-whitespace offset (the resolver
//! rewrites the *trimmed* text; tokens never live in the surrounding
//! whitespace, so the shift is exact).

use oxc_ast_visit::Visit;
use vize_atelier_core::SimpleExpressionNode;
use vize_carton::{String, ToCompactString, cstr};

use super::context::GenerateContext;
use super::expression::{
    ExpressionRewriteCollector, apply_rewrites, is_literal_expression, is_simple_path_expression,
    resolve_with_oxc,
};

/// Node-aware `resolve_expression`: byte-identical to
/// `expression::resolve_expression(ctx, node.content.as_str())`, minus the
/// throwaway parse when the retained AST applies.
pub(super) fn resolve_expression_node(
    ctx: &GenerateContext<'_>,
    node: &SimpleExpressionNode<'_>,
) -> String {
    let expr = node.content;
    let trimmed = expr.trim();
    if trimmed.is_empty() {
        return String::default();
    }

    if is_literal_expression(trimmed) {
        return trimmed.to_compact_string();
    }

    if is_simple_path_expression(trimmed) {
        return ctx.resolve_simple_reference(trimmed);
    }

    if let Some(js) = vize_atelier_core::retained::retained_whole_expression(node)
        && vize_atelier_core::retained::js_module_compatible(&js)
    {
        // Retained spans are content-relative; the resolver rewrites the
        // trimmed text, so shift by the leading whitespace (tokens never
        // live in the surrounding whitespace).
        let lead = trimmed.as_ptr().addr() - expr.as_ptr().addr();
        let mut collector = ExpressionRewriteCollector::new(ctx);
        collector.visit_expression(js.ast);
        let resolved = apply_rewrites(trimmed, collector.rewrites, lead);
        #[cfg(any(test, feature = "legacy-differential"))]
        assert_resolve_agrees(ctx, trimmed, &resolved, false);
        return resolved;
    }

    if let Some(resolved) = resolve_with_oxc(ctx, trimmed) {
        return resolved;
    }

    // Match the string entry: parse failure is a terminal opaque passthrough,
    // never another attempt to infer JavaScript from token-shaped substrings.
    ctx.invalid_expression.set(true);
    trimmed.to_compact_string()
}

/// A reference that the event writer will call with its generated event argument.
/// Preserve its authored token span and lexical scopes without parsing a wrapper.
pub(super) fn resolve_handler_reference_node(
    ctx: &GenerateContext<'_>,
    node: &SimpleExpressionNode<'_>,
) -> String {
    if ctx.setup_handler_receiver.is_none() {
        return resolve_expression_node(ctx, node);
    }
    let trimmed = node.content.trim();
    let mut collector = ExpressionRewriteCollector::new(ctx);
    if is_simple_path_expression(trimmed)
        && let Some(reference) = collector.setup_call_rewrite(trimmed)
    {
        return reference;
    }
    if let Some(js) = vize_atelier_core::retained::retained_whole_expression(node)
        && vize_atelier_core::retained::js_module_compatible(&js)
        && let oxc_ast::ast::Expression::Identifier(callee) = js.ast.get_inner_expression()
        && collector.push_setup_callee_rewrite(callee)
    {
        let lead = trimmed.as_ptr().addr() - node.content.as_ptr().addr();
        return apply_rewrites(trimmed, collector.rewrites, lead);
    }
    resolve_expression_node(ctx, node)
}

/// Emit a model assignment callback from its authored target. Its implicit
/// event parameter has the same scope as a parsed callback, even when a
/// computed key itself mentions `$event`.
pub(super) fn resolve_model_update_node(
    ctx: &GenerateContext<'_>,
    node: &SimpleExpressionNode<'_>,
) -> String {
    let target = node.content.trim();
    if let Some(js) = vize_atelier_core::retained::retained_whole_expression(node)
        && vize_atelier_core::retained::js_module_compatible(&js)
    {
        let lead = node.content.len() - node.content.trim_start().len();
        let mut collector = ExpressionRewriteCollector::new(ctx);
        collector.add_event_parameter();
        collector.visit_expression(js.ast);
        let resolved = apply_rewrites(target, collector.rewrites, lead);
        #[cfg(any(test, feature = "legacy-differential"))]
        assert_resolve_agrees(ctx, target, &resolved, true);
        return cstr!("$event => (({resolved}) = $event)");
    }
    if is_simple_path_expression(target) && !target.contains("$event") {
        return cstr!(
            "$event => (({}) = $event)",
            ctx.resolve_simple_reference(target)
        );
    }
    ctx.resolve_expression(&cstr!("$event => (({target}) = $event)"))
}

/// Resolve an inline body with its implicit parameter already bound. Retained
/// expressions keep the parse-once path; authored callbacks never enter here.
pub(super) fn resolve_inline_handler_node(
    ctx: &GenerateContext<'_>,
    node: &SimpleExpressionNode<'_>,
) -> String {
    let handler = node.content.trim();
    if let Some(js) = vize_atelier_core::retained::retained_whole_expression(node)
        && vize_atelier_core::retained::js_module_compatible(&js)
    {
        let lead = node.content.len() - node.content.trim_start().len();
        let mut collector = ExpressionRewriteCollector::new(ctx);
        collector.add_event_parameter();
        collector.visit_expression(js.ast);
        let resolved = apply_rewrites(handler, collector.rewrites, lead);
        #[cfg(any(test, feature = "legacy-differential"))]
        assert_resolve_agrees(ctx, handler, &resolved, true);
        return cstr!("$event => ({resolved})");
    }
    // For a statement body or unsupported retained dialect, bind before the
    // fallback resolver walks the synthesized callback. Parsing, rather than
    // punctuation scanning, decides whether the body returns an expression.
    let allocator = vize_atelier_core::expr_parse_probe::parse_arena();
    let expression = cstr!("({handler}\n)");
    let is_expression = oxc_parser::Parser::new(
        &allocator,
        &expression,
        oxc_span::SourceType::ts().with_module(true),
    )
    .parse_expression()
    .is_ok();
    let callback = if is_expression {
        cstr!("$event => ({handler}\n)")
    } else {
        cstr!("$event => {{\n{handler}\n}}")
    };
    resolve_with_oxc(ctx, &callback).unwrap_or_else(|| {
        ctx.invalid_expression.set(true);
        callback
    })
}

/// Davinci P1-7 differential lane: the retained walk must reproduce the
/// legacy `resolve_with_oxc` expression branch byte-for-byte. That branch
/// counts through the P0-3 probe, so the dual-run replicates it in an
/// uncounted arena instead — lane-only work stays off the production
/// re-parse floor. Divergence panics, never averages.
#[cfg(any(test, feature = "legacy-differential"))]
fn assert_resolve_agrees(ctx: &GenerateContext<'_>, expr: &str, retained: &str, event_local: bool) {
    use oxc_parser::Parser;
    use oxc_span::SourceType;

    let allocator = oxc_allocator::Allocator::default();
    let source_type = SourceType::default()
        .with_module(true)
        .with_typescript(ctx.is_ts);
    let mut wrapped = String::with_capacity(expr.len() + 3);
    wrapped.push('(');
    wrapped.push_str(expr);
    wrapped.push('\n');
    wrapped.push(')');
    // A legacy parse failure is a divergence too: the dialect gate admitted
    // an expression the legacy vapor parse rejects.
    let legacy = Parser::new(&allocator, wrapped.as_str(), source_type)
        .parse_expression()
        .ok()
        .map(|parsed| {
            let mut collector = ExpressionRewriteCollector::new(ctx);
            if event_local {
                collector.add_event_parameter();
            }
            collector.visit_expression(&parsed);
            apply_rewrites(expr, collector.rewrites, 1)
        });
    assert_eq!(
        Some(retained),
        legacy.as_deref(),
        "davinci-differential (P1-7): retained vapor resolve diverged from the legacy re-parse for expression {expr:?}"
    );
    vize_atelier_core::retained::differential::record_vapor_resolve_comparison();
}
