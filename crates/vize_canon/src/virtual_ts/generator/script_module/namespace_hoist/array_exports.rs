//! A module-level `export type Mode = typeof modes[number]` must be able to
//! read `modes` before TypeScript infers the component's props. Projecting it
//! through the return of `__setup()` makes that inference depend on Mode again.

use oxc_ast::ast::{
    BindingPattern, Declaration, Expression, Statement, TSTypeQuery, TSTypeQueryExprName,
    VariableDeclarationKind,
};
use oxc_ast_visit::{Visit, walk};
use vize_carton::{CompactString, FxHashSet};

#[derive(Default)]
struct TypeQueries<'a>(FxHashSet<&'a str>);

impl<'a> Visit<'a> for TypeQueries<'a> {
    fn visit_ts_type_query(&mut self, query: &TSTypeQuery<'a>) {
        if let TSTypeQueryExprName::IdentifierReference(id) = &query.expr_name {
            self.0.insert(id.name.as_str());
        }
        walk::walk_ts_type_query(self, query);
    }
}

pub(super) fn collect(
    body: &[Statement<'_>],
    spans: &mut Vec<(u32, u32)>,
    hoisted: &mut FxHashSet<CompactString>,
) {
    let mut queries = TypeQueries::default();
    for statement in body {
        if let Statement::ExportNamedDeclaration(export) = statement
            && let Some(
                decl @ (Declaration::TSTypeAliasDeclaration(_)
                | Declaration::TSInterfaceDeclaration(_)),
            ) = &export.declaration
        {
            queries.visit_declaration(decl);
        }
    }
    if queries.0.is_empty() {
        return;
    }
    for statement in body {
        let Statement::ExportNamedDeclaration(export) = statement else {
            continue;
        };
        // Move one complete, self-contained statement. An annotation, a spread
        // or another declarator may depend on a binding that stays in setup.
        if let Some(Declaration::VariableDeclaration(decl)) = &export.declaration
            && decl.kind == VariableDeclarationKind::Const
            && let [binding] = decl.declarations.as_slice()
            && binding.type_annotation.is_none()
            && let BindingPattern::BindingIdentifier(id) = &binding.id
            && queries.0.contains(id.name.as_str())
            && binding.init.as_ref().is_some_and(is_literal_array)
        {
            spans.push((export.span.start, export.span.end));
            hoisted.insert(CompactString::new(id.name.as_str()));
        }
    }
}

// Preserve the authored widening of a plain array and the literal element
// types of an `as const` tuple. Neither form needs a synthesized type.
fn is_literal_array(init: &Expression<'_>) -> bool {
    let expression = match init.without_parentheses() {
        Expression::TSAsExpression(assertion)
            if assertion.type_annotation.is_const_type_reference() =>
        {
            assertion.expression.without_parentheses()
        }
        other => other,
    };
    let Expression::ArrayExpression(array) = expression else {
        return false;
    };
    array
        .elements
        .iter()
        .all(|element| element.as_expression().is_some_and(Expression::is_literal))
}
