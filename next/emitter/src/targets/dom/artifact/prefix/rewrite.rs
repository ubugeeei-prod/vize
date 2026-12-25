//! `rewrite_expression` (`steps::expression::rewrite` + `reparse` +
//! `retained_rewrite`), ported for the no-binding, non-TS lane: the
//! retained AST drives a span splice when the dialect gate admits it;
//! everything else re-parses through the legacy chain — wrapped
//! expression parse, whole-program parse, simple-identifier fallback —
//! whose byte behavior is the shipped lane's.

use oxc_ast::ast::Expression;
use oxc_ast_visit::Visit;
use oxc_parser::Parser;
use oxc_span::SourceType;
use vize_shared_lib::expression_guard::{
    expression_exceeds_max_depth, expression_has_balanced_delimiters,
};
use vize_shared_lib::{Allocator, String};

use super::Erased;
use super::collector::IdentifierCollector;
use super::globals::{is_generated_filter_helper, is_simple_identifier};
use super::scope::PrefixScope;
use super::splice::splice_insertions;
use vize_ir_l2::expr::js::js_module_compatible;

mod reparse;
use reparse::rewrite_reparsed;

/// A retained AST beside the text it describes: `ast` was parsed from
/// `text[offset..offset + len]`, so its spans shift by `offset`. A span of
/// `ast` minus `base` is a byte position in `source`: `base` is 0 for an
/// expression parsed alone and the expression's start for one retained from
/// a whole host program.
#[derive(Clone, Copy)]
pub(super) struct Retained<'r, 'a> {
    pub(super) ast: &'r Expression<'a>,
    pub(super) source: &'a str,
    pub(super) offset: usize,
    pub(super) base: u32,
}

pub(super) struct RewriteResult {
    pub(super) code: String,
    /// Set when a binding was read through `_unref(…)`; the emit marks
    /// that helper once, after the body, the way the shipped lane appends
    /// it after every used helper.
    pub(super) used_unref: bool,
    pub(super) used_is_ref: bool,
    pub(super) has_identifier_references: bool,
    /// The shipped lane reports `X_INVALID_EXPRESSION` here; the emit
    /// refuses instead (the diagnostic is not recoverable, so the corpus
    /// lane never compares such a template).
    pub(super) parse_error: bool,
}

fn js_module() -> SourceType {
    SourceType::default().with_module(true)
}

fn ts_module() -> SourceType {
    SourceType::ts().with_module(true)
}

/// `content` arrives type-erased: the boundary in `prefix.rs` owns that.
pub(super) fn rewrite_expression(
    erased: &Erased<'_, '_, '_>,
    scope: &PrefixScope<'_>,
    as_params: bool,
) -> RewriteResult {
    let js_content = erased.js();
    let retained = erased.retained;
    let content = erased.authored;
    if !as_params
        && let Some(js) = retained
        && erased.proven_js()
    {
        // The detection scan can false-positive on TS-free text (` as `
        // inside a string literal) and rewrite bytes through the codegen
        // round-trip. Only the identity outcome keeps the retained byte
        // proof; changed bytes rejoin the legacy chain.
        if !erased.changed() {
            return project_aliases(rewrite_retained(content, js, scope), scope);
        }
        return project_aliases(
            rewrite_reparsed(String::from(js_content), content, retained, scope),
            scope,
        );
    }
    let overflows = expression_exceeds_max_depth(content);
    if overflows || !expression_has_balanced_delimiters(content) {
        return RewriteResult {
            code: String::from(content),
            used_unref: false,
            used_is_ref: false,
            has_identifier_references: false,
            parse_error: !overflows,
        };
    }
    let js_content = String::from(js_content);
    if as_params {
        // The original text is re-checked as TypeScript: the official
        // compiler accepts params the stripping fallback could not lower.
        let accepted = parses_as_params_prefix(js_content.as_str(), js_module())
            || (scope.is_ts() && parses_as_params_prefix(content, ts_module()));
        return RewriteResult {
            code: js_content,
            used_unref: false,
            used_is_ref: false,
            has_identifier_references: false,
            parse_error: !accepted,
        };
    }
    project_aliases(
        rewrite_reparsed(js_content, content, retained, scope),
        scope,
    )
}

/// The transform's `rewrite_props_aliases` post-pass over both prop
/// objects; a parse failure passes the raw text through untouched.
fn project_aliases(result: RewriteResult, scope: &PrefixScope<'_>) -> RewriteResult {
    if result.parse_error {
        return result;
    }
    RewriteResult {
        code: super::aliases::rewrite_props_aliases(
            result.code,
            scope.bindings(),
            &["__props", "$props"],
        ),
        used_unref: result.used_unref,
        used_is_ref: result.used_is_ref,
        has_identifier_references: result.has_identifier_references,
        parse_error: false,
    }
}

fn rewrite_retained(
    content: &str,
    retained: Retained<'_, '_>,
    scope: &PrefixScope<'_>,
) -> RewriteResult {
    let mut collector =
        IdentifierCollector::new_unwrapped(scope, content, retained.offset, retained.base);
    collector.visit_expression(retained.ast);
    let used_unref = collector.used_unref;
    let used_is_ref = collector.used_is_ref;
    let has_identifier_references = collector.has_identifier_references;
    let code = splice_insertions(content, collector.rewrites, collector.suffix_rewrites, 0);
    RewriteResult {
        code,
        used_unref,
        used_is_ref,
        has_identifier_references,
        parse_error: false,
    }
}

/// `parse_checks::parse_as_params`: the synthesized `(content) => null` parse.
/// The shipped rewrite check accepts a parsed prefix; keep that behavior for
/// codegen compatibility while the L2 selector validates the whole pattern.
fn parses_as_params_prefix(content: &str, source_type: SourceType) -> bool {
    let allocator = Allocator::new();
    let mut wrapped = String::with_capacity(content.len() + 12);
    wrapped.push('(');
    wrapped.push_str(content);
    wrapped.push_str(") => null");
    Parser::new(allocator.as_oxc(), wrapped.as_str(), source_type)
        .parse_expression()
        .is_ok()
}

/// Validate the complete synthesized `(content) => null` arrow expression.
fn parses_as_params(content: &str, source_type: SourceType) -> bool {
    let allocator = Allocator::new();
    let mut wrapped = String::with_capacity(content.len() + 12);
    wrapped.push('(');
    wrapped.push_str(content);
    wrapped.push_str(") => null");
    let Ok(Expression::ArrowFunctionExpression(arrow)) =
        Parser::new(allocator.as_oxc(), wrapped.as_str(), source_type).parse_expression()
    else {
        return false;
    };
    arrow.span.start == 0 && arrow.span.end as usize == wrapped.len()
}

/// Slot props are a binding pattern, not an arbitrary expression. Refuse a
/// malformed pattern so the compatibility parser can report its diagnostic.
pub(in crate::targets::dom::artifact) fn slot_params_syntax_valid(
    content: &str,
    is_ts: bool,
) -> bool {
    parses_as_params(content, js_module()) || (is_ts && parses_as_params(content, ts_module()))
}

/// `parse_checks::parses_as_typescript`: the wrapped expression parse,
/// then the whole-program parse, both as TypeScript.
fn parses_as_typescript(content: &str) -> bool {
    let expr_allocator = Allocator::new();
    let mut wrapped = String::with_capacity(content.len() + 2);
    wrapped.push('(');
    wrapped.push_str(content);
    wrapped.push(')');
    if Parser::new(expr_allocator.as_oxc(), wrapped.as_str(), ts_module())
        .parse_expression()
        .is_ok()
    {
        return true;
    }
    let program_allocator = Allocator::new();
    Parser::new(program_allocator.as_oxc(), content, ts_module())
        .parse()
        .diagnostics
        .is_empty()
}

/// The legacy prefix parse: `Parser::parse_expression` over the bare
/// text, which accepts a leading complete expression and ignores the rest.
pub(super) fn with_prefix_parse<T>(
    content: &str,
    decide: impl FnOnce(&Expression<'_>) -> T,
) -> Option<T> {
    if !vize_shared_lib::expression_guard::expression_is_safe_to_parse(content) {
        return None;
    }
    let allocator = Allocator::new();
    Parser::new(allocator.as_oxc(), content, js_module())
        .parse_expression()
        .ok()
        .map(|expr| decide(&expr))
}

/// Classify a complete handler expression, never a statement-list prefix.
pub(super) fn with_whole_expression<T>(
    content: &str,
    decide: impl FnOnce(&Expression<'_>) -> T,
) -> Option<T> {
    use oxc_span::GetSpan;
    if !vize_shared_lib::expression_guard::expression_is_safe_to_parse(content) {
        return None;
    }
    let allocator = Allocator::new();
    let wrapped = vize_shared_lib::cstr!("({content}\n)");
    let expr = Parser::new(allocator.as_oxc(), &wrapped, js_module())
        .parse_expression()
        .ok()?;
    (expr.span().end as usize == wrapped.len()).then(|| decide(expr.get_inner_expression()))
}

#[cfg(test)]
mod tests {
    use super::super::{PrefixScope, Site, node_content, prefix_expression};
    use super::{js_module, parses_as_params, slot_params_syntax_valid};
    use oxc_ast::ast::{Expression, Statement};
    use oxc_span::GetSpan;
    use vize_ir_l2::expr::JsExpr;
    use vize_ir_l2::expr::js::JsCoordinates;
    use vize_shared_lib::{Allocator, Span};

    /// A host program keeps its expressions' file-absolute spans; L2 retains
    /// them with identity coordinates whose prefix is the expression start.
    #[test]
    fn retained_expressions_with_file_absolute_spans_are_prefixed_in_place() {
        let allocator = Allocator::default();
        let source = "let unused = 0;\nlet value = foo + bar.baz;\n";
        let program =
            oxc_parser::Parser::new(allocator.as_oxc(), source, oxc_span::SourceType::mjs())
                .parse()
                .program;
        let program = allocator.as_oxc().alloc(program);
        let Some(Statement::VariableDeclaration(declaration)) = program.body.get(1) else {
            panic!("second statement declares");
        };
        let Some(ast @ Expression::BinaryExpression(_)) = &declaration.declarations[0].init else {
            panic!("binary initializer");
        };
        let span = Span::new(ast.span().start, ast.span().end);
        let text = &source[span.start as usize..span.end as usize];
        let coordinates = JsCoordinates::checked(source, text, span, span.start, &[]).unwrap();
        let js = JsExpr::from_retained_in(&allocator, ast, text, span, coordinates).unwrap();
        let scope = PrefixScope::new(None, true, false, false);
        let content = node_content(source, js.source, js.span);
        let Ok(prefixed) = prefix_expression(&scope, &content, Some(js), Site::Expression) else {
            panic!("the retained expression is prefixable");
        };
        assert_eq!(prefixed.text.as_str(), "_ctx.foo + _ctx.bar.baz");
    }

    #[test]
    fn slot_params_must_consume_the_complete_arrow_expression() {
        assert!(slot_params_syntax_valid("{ item }", false));
        assert!(!slot_params_syntax_valid("item) => null; (other", false));
        assert!(!parses_as_params("item) => null; (other", js_module()));
    }
}
