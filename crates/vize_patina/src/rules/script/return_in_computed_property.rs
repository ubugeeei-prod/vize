//! script/return-in-computed-property
//!
//! Require a return value in every computed getter. A getter that can finish
//! without returning a value yields `undefined`, which is almost always a bug (a
//! forgotten branch, a dropped `return`, or a body run only for side effects).
//! This rule flags computed getters with a reachable fallthrough or bare return.
//!
//! Both API styles are covered: the Options API (`computed: { foo() {} }` and
//! the accessor form `computed: { foo: { get() {} } }`) and the Composition API
//! (`computed(() => {})` and the writable `computed({ get() {} })` form). A
//! concise-body arrow (`() => expr`) always returns its expression and is never
//! flagged. A `return` inside a nested function is that function's own and does
//! not count toward the getter's return.
//!
//! A `switch` without `default` is a path out of the switch unless the getter
//! declares its return type (`computed<T>(...)` or an annotated getter) and
//! that type excludes `undefined`: TypeScript then proves exhaustiveness from
//! the discriminant's type, which this syntactic rule cannot see.
//!
//! Port of [`vue/return-in-computed-property`](https://eslint.vuejs.org/rules/return-in-computed-property.html).

use super::component_options::component_option_spans;
use super::{ScriptLintResult, ScriptRule, ScriptRuleMeta};
use crate::diagnostic::{LintDiagnostic, Severity};
use oxc_ast::ast::{
    Argument, ArrowFunctionExpression, CallExpression, Expression, Function, ObjectExpression,
    ObjectProperty, ObjectPropertyKind, Program, PropertyKey, PropertyKind, Statement, TSType,
    TSTypeAnnotation,
};
use oxc_ast_visit::{
    Visit,
    walk::{walk_call_expression, walk_object_expression, walk_object_property},
};
use oxc_span::Span;

mod flow;

static META: ScriptRuleMeta = ScriptRuleMeta {
    name: "script/return-in-computed-property",
    description: "Require a return value in every computed getter",
    default_severity: Severity::Error,
};

/// Require a return value in every computed getter.
pub struct ReturnInComputedProperty;

impl ScriptRule for ReturnInComputedProperty {
    fn meta(&self) -> &'static ScriptRuleMeta {
        &META
    }

    #[inline]
    fn uses_ast(&self) -> bool {
        true
    }

    #[inline]
    fn check_program<'a>(
        &self,
        program: &'a Program<'a>,
        source: &str,
        offset: usize,
        result: &mut ScriptLintResult,
    ) {
        // Reuse the component identity shared by Options API rules: an
        // arbitrary configuration or nested data object may also have a
        // `computed` key without declaring Vue computed getters.
        ComputedVisitor {
            offset,
            result,
            components: component_option_spans(program, source),
            in_component: false,
        }
        .visit_program(program);
    }
}

/// Walks the program for every computed getter and checks it returns a value.
struct ComputedVisitor<'result> {
    offset: usize,
    result: &'result mut ScriptLintResult,
    components: Vec<Span>,
    in_component: bool,
}

impl<'a> Visit<'a> for ComputedVisitor<'_> {
    fn visit_object_expression(&mut self, object: &ObjectExpression<'a>) {
        let previous = self.in_component;
        self.in_component = self.components.contains(&object.span);
        walk_object_expression(self, object);
        self.in_component = previous;
    }

    /// Composition API: `computed(getter)` / `computed({ get() {} })`.
    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        if matches!(&it.callee, Expression::Identifier(id) if id.name == "computed")
            && let Some(expression) = it.arguments.first().and_then(Argument::as_expression)
            && let Some(getter) = getter_from_value(expression)
        {
            let declared = it
                .type_arguments
                .as_ref()
                .and_then(|arguments| arguments.params.first());
            check_getter(getter, declared, self.offset, self.result);
        }
        walk_call_expression(self, it);
    }

    /// Options API: only a component definition's own `computed` option.
    fn visit_object_property(&mut self, it: &ObjectProperty<'a>) {
        if self.in_component
            && !it.computed
            && matches!(property_key_name(&it.key), Some("computed"))
            && let Expression::ObjectExpression(object) = &it.value
        {
            for property in &object.properties {
                if let ObjectPropertyKind::ObjectProperty(entry) = property
                    && !entry.computed
                    && let Some(getter) = getter_from_value(&entry.value)
                {
                    check_getter(getter, None, self.offset, self.result);
                }
            }
        }
        walk_object_property(self, it);
    }
}

/// A computed getter whose block body must contain a value-returning `return`.
enum Getter<'a> {
    /// A `function` / method getter (`foo() {}`, `get() {}`).
    Function(&'a Function<'a>),
    /// An arrow getter (`() => {}`).
    Arrow(&'a ArrowFunctionExpression<'a>),
}

/// Interpret a getter-position value: a `function`/arrow getter directly, or the
/// `get` accessor of a `{ get() {}, set() {} }` writable form.
fn getter_from_value<'a>(value: &'a Expression<'a>) -> Option<Getter<'a>> {
    match unwrap_expression(value) {
        Expression::FunctionExpression(function) => Some(Getter::Function(function)),
        Expression::ArrowFunctionExpression(arrow) => Some(Getter::Arrow(arrow)),
        Expression::ObjectExpression(object) => accessor_get(object),
        _ => None,
    }
}

/// Locate the `get` accessor inside `{ get() {}, set() {} }`.
fn accessor_get<'a>(object: &'a ObjectExpression<'a>) -> Option<Getter<'a>> {
    for property in &object.properties {
        let ObjectPropertyKind::ObjectProperty(property) = property else {
            continue;
        };
        if property.computed {
            continue;
        }
        let is_get = property.kind == PropertyKind::Get
            || matches!(property_key_name(&property.key), Some("get"));
        if !is_get {
            continue;
        }
        match unwrap_expression(&property.value) {
            Expression::FunctionExpression(function) => return Some(Getter::Function(function)),
            Expression::ArrowFunctionExpression(arrow) => return Some(Getter::Arrow(arrow)),
            _ => {}
        }
    }
    None
}

/// Report the getter unless its block body has a value-returning `return`.
/// `declared` is the `computed<T>` type argument, when there is one.
fn check_getter(
    getter: Getter<'_>,
    declared: Option<&TSType<'_>>,
    offset: usize,
    result: &mut ScriptLintResult,
) {
    let (span, statements, return_type): (Span, _, _) = match getter {
        // No body (e.g. a TS overload signature): nothing to analyze.
        Getter::Function(function) => match function.body.as_ref() {
            Some(body) => (function.span, &body.statements, &function.return_type),
            None => return,
        },
        // An expression-bodied arrow (`() => expr`) implicitly returns its
        // expression; only block bodies can be missing a return.
        Getter::Arrow(arrow) if arrow.expression => return,
        Getter::Arrow(arrow) => (arrow.span, &arrow.body.statements, &arrow.return_type),
    };
    let declared = declared.or_else(|| declared_type(return_type.as_deref()));

    if body_returns_value(statements, declared) {
        return;
    }

    let start = offset as u32 + span.start;
    let end = offset as u32 + span.end;
    result.add_diagnostic(
        LintDiagnostic::error(
            META.name,
            "Expected to return a value in this computed property.",
            start,
            end,
        )
        .with_label("computed getter without a return value", start, end)
        .with_help(
            "A computed getter must return the derived value. Add a `return` that yields a \
             value on every path through the getter.",
        ),
    );
}

/// Every reachable normal completion must yield the getter's value.
/// `declared` is the function's declared return type, when it has one.
pub(super) fn body_returns_value(
    statements: &[Statement<'_>],
    declared: Option<&TSType<'_>>,
) -> bool {
    flow::returns_value(statements, declared.is_some_and(excludes_undefined))
}

/// The type a return type annotation declares.
pub(super) fn declared_type<'b, 'a>(
    annotation: Option<&'b TSTypeAnnotation<'a>>,
) -> Option<&'b TSType<'a>> {
    annotation.map(|annotation| &annotation.type_annotation)
}

/// Whether TypeScript rejects an implicit `undefined` completion for a
/// function declaring this return type. `undefined`, `void`, `any` and
/// `unknown` accept one; a named type is taken as written, since its members
/// are not visible here.
fn excludes_undefined(declared: &TSType<'_>) -> bool {
    match declared {
        TSType::TSUndefinedKeyword(_)
        | TSType::TSVoidKeyword(_)
        | TSType::TSAnyKeyword(_)
        | TSType::TSUnknownKeyword(_) => false,
        TSType::TSUnionType(union) => union.types.iter().all(excludes_undefined),
        TSType::TSParenthesizedType(inner) => excludes_undefined(&inner.type_annotation),
        _ => true,
    }
}

/// Strip parentheses and TS-only wrappers so the underlying node is seen.
fn unwrap_expression<'a, 'b>(expression: &'b Expression<'a>) -> &'b Expression<'a> {
    match expression {
        Expression::ParenthesizedExpression(p) => unwrap_expression(&p.expression),
        Expression::TSAsExpression(ts) => unwrap_expression(&ts.expression),
        Expression::TSSatisfiesExpression(ts) => unwrap_expression(&ts.expression),
        Expression::TSNonNullExpression(ts) => unwrap_expression(&ts.expression),
        _ => expression,
    }
}

fn property_key_name<'a>(key: &'a PropertyKey<'a>) -> Option<&'a str> {
    match key {
        PropertyKey::StaticIdentifier(id) => Some(id.name.as_str()),
        PropertyKey::StringLiteral(string) => Some(string.value.as_str()),
        _ => None,
    }
}

#[cfg(test)]
mod tests;
