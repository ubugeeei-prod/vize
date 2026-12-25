//! Original semantic-ID controls for the local ownership lookup boundary.

use super::{module_helper_binding_collision, requires_owner};
use oxc_ast::ast::{CallExpression, Expression, IdentifierReference, Statement};
use oxc_ast_visit::{Visit, walk};
use oxc_parser::Parser;
use oxc_semantic::{Scoping, SemanticBuilder};
use oxc_span::SourceType;
use vize_shared_lib::ensure_sufficient_stack;

#[expect(
    clippy::panic,
    reason = "fixture helper requires a final original map call"
)]
fn inspect(
    source: &str,
    source_type: SourceType,
    check: impl FnOnce(&CallExpression<'_>, &Scoping),
) {
    let allocator = oxc_allocator::Allocator::default();
    let parsed = Parser::new(&allocator, source, source_type).parse();
    assert!(!parsed.panicked);
    assert!(parsed.diagnostics.is_empty(), "{:?}", parsed.diagnostics);
    let semantic = SemanticBuilder::new().build(&parsed.program);
    assert!(
        semantic.diagnostics.is_empty(),
        "{:?}",
        semantic.diagnostics
    );
    let scopes = semantic.semantic.into_scoping();
    let Some(Statement::ExpressionStatement(statement)) = parsed.program.body.last() else {
        panic!("fixture ends with its actual map call");
    };
    let Expression::CallExpression(call) = statement.expression.get_inner_expression() else {
        panic!("fixture ends with its actual map call");
    };
    check(call, &scopes);
}

#[test]
fn original_callback_owners_and_equal_spelling_shadows_keep_their_distinct_meaning() {
    for (source, expected) in [
        (
            "rows.map(function(value) { return <i>{value}</i>; });",
            false,
        ),
        (
            "rows.map(function(value) { const local = value; return <i>{local}</i>; });",
            false,
        ),
        (
            "rows.map(function(value) { return <i>{arguments[1]}</i>; });",
            true,
        ),
        (
            r"rows.map(function(value) { return <i>{\u0061rguments[1]}</i>; });",
            true,
        ),
        (
            "rows.map(function(value) { return <i>{(() => arguments[1])()}</i>; });",
            true,
        ),
        (
            "rows.map(function(value) { return <i>{this.value}</i>; });",
            true,
        ),
        (
            "rows.map(function(value) { return <i>{new.target}</i>; });",
            true,
        ),
        (
            "rows.map(function(value) { return <i>{(() => this)()}</i>; });",
            true,
        ),
        (
            "rows.map(function(value) { return <i>{(() => new.target)()}</i>; });",
            true,
        ),
        (
            "rows.map(function(value) { return <i>{(function nested() { return [this, arguments, new.target]; })()}</i>; });",
            false,
        ),
        (
            "rows.map(function(value) { return <i>{(function nested() { return (() => [this, arguments, new.target])(); })()}</i>; });",
            false,
        ),
        (
            "rows.map(function callback(value) { return <i>{callback.name}</i>; });",
            true,
        ),
        (
            "rows.map(function callback(value) { return <i>{(function nested() { return callback; })()}</i>; });",
            true,
        ),
        (
            "const callback = 'outer'; rows.map(function callback(value) { return <i>{(callback => callback.name)(value)}</i>; });",
            false,
        ),
        (
            "rows.map(function callback(value) { return <i>{(function nested(callback) { return callback; })(value)}</i>; });",
            false,
        ),
    ] {
        inspect(source, SourceType::jsx(), |call, scopes| {
            assert_eq!(requires_owner(call, Some(scopes)), expected, "{source}");
        });
    }
    // Explicit arguments bindings are valid in sloppy scripts, not modules.
    // These exercise the same original-ID visitor without changing admission.
    for source in [
        "rows.map(function(arguments) { return <i>{arguments[0]}</i>; });",
        "rows.map(function(value) { const arguments = [value]; return <i>{(() => arguments[0])()}</i>; });",
        "rows.map(function(value) { return <i>{((arguments) => arguments[0])([value])}</i>; });",
    ] {
        inspect(source, SourceType::cjs().with_jsx(true), |call, scopes| {
            assert!(!requires_owner(call, Some(scopes)), "{source}");
        });
    }
}

struct RemoveReferenceIds<'n> {
    name: &'n str,
    removed: bool,
}

impl<'a> Visit<'a> for RemoveReferenceIds<'_> {
    fn visit_identifier_reference(&mut self, reference: &IdentifierReference<'a>) {
        if reference.name == self.name {
            self.removed |= reference.reference_id.replace(None).is_some();
        }
    }

    fn visit_expression(&mut self, expression: &Expression<'a>) {
        ensure_sufficient_stack(|| walk::walk_expression(self, expression));
    }
}

#[test]
fn missing_ids_remain_fail_closed_for_private_self_and_lexical_arguments_only() {
    for (source, source_type, name, before, after) in [
        (
            "rows.map(function(value) { return <i>{value}</i>; });",
            SourceType::jsx(),
            "value",
            false,
            false,
        ),
        (
            "rows.map(function callback(value) { return <i>{value}</i>; });",
            SourceType::jsx(),
            "value",
            false,
            true,
        ),
        (
            "rows.map(function callback(value) { return <i>{(function nested() { return value; })()}</i>; });",
            SourceType::jsx(),
            "value",
            false,
            true,
        ),
        (
            "rows.map(function(value) { return <i>{arguments[0]}</i>; });",
            SourceType::jsx(),
            "arguments",
            true,
            true,
        ),
        (
            "rows.map(function(arguments) { return <i>{(() => arguments[0])()}</i>; });",
            SourceType::cjs().with_jsx(true),
            "arguments",
            false,
            true,
        ),
        (
            "rows.map(function(value) { return <i>{(function nested() { return (() => arguments[0])(); })()}</i>; });",
            SourceType::jsx(),
            "arguments",
            false,
            false,
        ),
    ] {
        inspect(source, source_type, |call, scopes| {
            assert_eq!(requires_owner(call, Some(scopes)), before, "{source}");
            let mut remove = RemoveReferenceIds {
                name,
                removed: false,
            };
            remove.visit_call_expression(call);
            assert!(remove.removed, "cleared an actual original reference ID");
            assert_eq!(requires_owner(call, Some(scopes)), after, "{source}");
        });
    }
}

#[test]
fn skipped_local_lookups_do_not_change_root_eval_or_canonical_helper_admission() {
    for (source, direct_eval, collision) in [
        (
            "rows.map(function(value) { return <i>{eval('value')}</i>; });",
            true,
            true,
        ),
        (
            "rows.map(function(value) { return <i>{(eval)('value')}</i>; });",
            true,
            true,
        ),
        (
            "rows.map(function(value) { return <i>{_createElementVNode}</i>; });",
            false,
            true,
        ),
        (
            "const _createElementVNode = 1; rows.map(function(value) { return <i>{value}</i>; });",
            false,
            true,
        ),
        (
            r"const \u005fcreateElementVNode = 1; rows.map(function(value) { return <i>{value}</i>; });",
            false,
            true,
        ),
        (
            "rows.map(function(value) { return <i>{globalThis.eval('value')}:{({_createElementVNode: value})}:{'eval(_Fragment)'}</i>; });",
            false,
            false,
        ),
    ] {
        inspect(source, SourceType::jsx(), |call, scopes| {
            assert_eq!(
                scopes.root_scope_flags().contains_direct_eval(),
                direct_eval
            );
            assert_eq!(module_helper_binding_collision(scopes), collision);
            assert!(!requires_owner(call, Some(scopes)), "{source}");
            assert_eq!(
                scopes.root_scope_flags().contains_direct_eval(),
                direct_eval
            );
            assert_eq!(module_helper_binding_collision(scopes), collision);
        });
    }
}
