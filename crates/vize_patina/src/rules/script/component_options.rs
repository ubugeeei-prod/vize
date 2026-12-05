//! Component option objects shared by the Vue options-API rules.
//!
//! A definition is an exported options object, a `defineComponent` /
//! `defineOptions` argument, the options object passed to `*.component()`, or
//! a component registration call. Inline objects written inside a component's
//! `components` map are local registrations, not additional file-level
//! definitions. Objects that appear only in a `mixins` array are not
//! definitions.

use oxc_ast::ast::{
    BindingPattern, CallExpression, ExportDefaultDeclarationKind, Expression, NewExpression,
    ObjectExpression, ObjectPropertyKind, Program, Statement,
};
use oxc_ast_visit::{Visit, walk};
use oxc_span::Span;
use vize_l0::FxHashMap;

/// Hand each component definition in `program` to `each`, once: the default
/// export's options first, then every defining or registering call in walk
/// order.
///
/// oxc's walk lends each call for its callback only, so a definition found
/// by the walk is handed over while the walk is still inside that call.
pub(super) fn for_each_component_definition<'a>(
    program: &'a Program<'a>,
    mut each: impl FnMut(&ObjectExpression<'_>),
) {
    walk_definitions(program, &mut each, false, "");
}

/// The span of each component definition in `program`, in the order
/// [`for_each_component_definition`] hands them over.
pub(super) fn component_definition_spans(program: &Program<'_>) -> Vec<Span> {
    walk_definitions(program, &mut |_| {}, false, "")
}

/// Every component options object, including inline and identifier-bound
/// local registrations. Unlike file-level definitions, these child options
/// also own Options API getters and methods.
pub(super) fn component_option_spans(program: &Program<'_>, source: &str) -> Vec<Span> {
    walk_definitions(program, &mut |_| {}, true, source)
}

/// The one walk behind both entry points. The rule's callback is a trait
/// object so every rule shares a single instance of oxc's program walk.
fn walk_definitions<'a>(
    program: &'a Program<'a>,
    each: &mut dyn FnMut(&ObjectExpression<'_>),
    include_local: bool,
    source: &str,
) -> Vec<Span> {
    let bindings = option_bindings(program);
    let mut collector = Collector {
        bindings: &bindings,
        spans: Vec::new(),
        each,
        include_local,
        source,
        markers: program
            .comments
            .iter()
            .filter(|comment| {
                include_local
                    && comment
                        .content_span()
                        .source_text(source)
                        .contains("@vue/component")
            })
            .map(|comment| comment.span)
            .collect(),
    };
    if let Some(object) = export_options(program, &bindings) {
        collector.found(object);
    }
    walk::walk_program(&mut collector, program);
    collector.spans
}

fn option_bindings<'a>(program: &'a Program<'a>) -> FxHashMap<&'a str, &'a ObjectExpression<'a>> {
    let mut bindings = FxHashMap::default();
    for statement in &program.body {
        let Statement::VariableDeclaration(declaration) = statement else {
            continue;
        };
        for declarator in &declaration.declarations {
            let (Some(init), BindingPattern::BindingIdentifier(identifier)) =
                (declarator.init.as_ref(), &declarator.id)
            else {
                continue;
            };
            if let Some(object) = object_from_expression(init, &bindings) {
                bindings.insert(identifier.name.as_str(), object);
            }
        }
    }
    bindings
}

fn export_options<'a>(
    program: &'a Program<'a>,
    bindings: &FxHashMap<&'a str, &'a ObjectExpression<'a>>,
) -> Option<&'a ObjectExpression<'a>> {
    for statement in &program.body {
        let Statement::ExportDefaultDeclaration(export) = statement else {
            continue;
        };
        if let Some(object) = options_from_export(&export.declaration, bindings) {
            return Some(object);
        }
    }
    None
}

fn options_from_export<'node, 'ast: 'node>(
    declaration: &'node ExportDefaultDeclarationKind<'ast>,
    bindings: &FxHashMap<&'ast str, &'ast ObjectExpression<'ast>>,
) -> Option<&'node ObjectExpression<'ast>> {
    match declaration {
        ExportDefaultDeclarationKind::ObjectExpression(object) => Some(object),
        ExportDefaultDeclarationKind::CallExpression(call) => object_from_call(call, bindings),
        ExportDefaultDeclarationKind::Identifier(identifier) => {
            bindings.get(identifier.name.as_str()).copied()
        }
        ExportDefaultDeclarationKind::ParenthesizedExpression(paren) => {
            object_from_expression(&paren.expression, bindings)
        }
        ExportDefaultDeclarationKind::TSAsExpression(ts_as) => {
            object_from_expression(&ts_as.expression, bindings)
        }
        ExportDefaultDeclarationKind::TSSatisfiesExpression(ts_satisfies) => {
            object_from_expression(&ts_satisfies.expression, bindings)
        }
        ExportDefaultDeclarationKind::TSNonNullExpression(ts_non_null) => {
            object_from_expression(&ts_non_null.expression, bindings)
        }
        _ => None,
    }
}

fn object_from_expression<'node, 'ast: 'node>(
    expression: &'node Expression<'ast>,
    bindings: &FxHashMap<&'ast str, &'ast ObjectExpression<'ast>>,
) -> Option<&'node ObjectExpression<'ast>> {
    match expression.get_inner_expression() {
        Expression::ObjectExpression(object) => Some(object),
        Expression::CallExpression(call) => object_from_call(call, bindings),
        Expression::Identifier(identifier) => bindings.get(identifier.name.as_str()).copied(),
        _ => None,
    }
}

fn object_from_call<'node, 'ast: 'node>(
    call: &'node CallExpression<'ast>,
    bindings: &FxHashMap<&'ast str, &'ast ObjectExpression<'ast>>,
) -> Option<&'node ObjectExpression<'ast>> {
    let Expression::Identifier(callee) = call.callee.get_inner_expression() else {
        return None;
    };
    if !matches!(
        callee.name.as_str(),
        "defineComponent" | "_defineComponent" | "defineOptions"
    ) {
        return None;
    }
    let argument = call.arguments.first()?;
    let expression = argument.as_expression()?;
    match expression.get_inner_expression() {
        Expression::ObjectExpression(object) => Some(object),
        Expression::Identifier(identifier) => bindings.get(identifier.name.as_str()).copied(),
        Expression::CallExpression(nested) => object_from_call(nested, bindings),
        _ => None,
    }
}

fn registered_component<'node, 'ast: 'node>(
    call: &'node CallExpression<'ast>,
    bindings: &FxHashMap<&'ast str, &'ast ObjectExpression<'ast>>,
) -> Option<&'node ObjectExpression<'ast>> {
    let member = call.callee.get_inner_expression().as_member_expression()?;
    if member.static_property_name() != Some("component") {
        return None;
    }
    let argument = call.arguments.get(1)?;
    let expression = argument.as_expression()?;
    object_from_expression(expression, bindings)
}

pub(super) fn static_property<'node, 'ast>(
    object: &'node ObjectExpression<'ast>,
    name: &str,
) -> Option<&'node Expression<'ast>> {
    for property in &object.properties {
        let ObjectPropertyKind::ObjectProperty(property) = property else {
            continue;
        };
        if property.computed {
            continue;
        }
        if property_key_name(&property.key) == Some(name) {
            return Some(&property.value);
        }
    }
    None
}

pub(super) fn property_key_name<'a>(key: &'a oxc_ast::ast::PropertyKey<'a>) -> Option<&'a str> {
    match key {
        oxc_ast::ast::PropertyKey::StaticIdentifier(identifier) => Some(identifier.name.as_str()),
        oxc_ast::ast::PropertyKey::StringLiteral(string) => Some(string.value.as_str()),
        _ => None,
    }
}

struct Collector<'ast, 'map> {
    bindings: &'map FxHashMap<&'ast str, &'ast ObjectExpression<'ast>>,
    spans: Vec<Span>,
    each: &'map mut dyn FnMut(&ObjectExpression<'_>),
    include_local: bool,
    source: &'map str,
    markers: Vec<Span>,
}

impl<'ast> Collector<'ast, '_> {
    fn found(&mut self, object: &ObjectExpression<'ast>) {
        if self
            .spans
            .iter()
            .any(|existing| existing.start == object.span.start)
        {
            return;
        }
        self.spans.push(object.span);
        (self.each)(object);
        if !self.include_local {
            return;
        }
        for property in &object.properties {
            if let ObjectPropertyKind::SpreadProperty(spread) = property
                && let Some(parent) = object_from_expression(&spread.argument, self.bindings)
            {
                self.found(parent);
            }
        }
        if let Some(parent) = static_property(object, "extends")
            .and_then(|value| object_from_expression(value, self.bindings))
        {
            self.found(parent);
        }
        if let Some(Expression::ArrayExpression(mixins)) =
            static_property(object, "mixins").map(Expression::get_inner_expression)
        {
            for mixin in &mixins.elements {
                if let Some(parent) = mixin
                    .as_expression()
                    .and_then(|value| object_from_expression(value, self.bindings))
                {
                    self.found(parent);
                }
            }
        }
        if let Some(Expression::ObjectExpression(registrations)) =
            static_property(object, "components").map(Expression::get_inner_expression)
        {
            for registration in &registrations.properties {
                if let ObjectPropertyKind::ObjectProperty(registration) = registration
                    && let Some(child) = object_from_expression(&registration.value, self.bindings)
                {
                    self.found(child);
                }
            }
        }
    }
}

impl<'ast> Visit<'ast> for Collector<'ast, '_> {
    fn visit_object_expression(&mut self, object: &ObjectExpression<'ast>) {
        let source = self.source;
        let before = self.markers.len();
        // A marker belongs to its first object, not every nested literal on
        // that same authored line. Consume it before walking the object's body.
        self.markers.retain(|marker| {
            !source
                .get(marker.end as usize..object.span.start as usize)
                .and_then(|gap| gap.split_once('\n'))
                .is_some_and(|(_, rest)| !rest.contains('\n'))
        });
        if self.markers.len() < before {
            self.found(object);
        }
        walk::walk_object_expression(self, object);
    }

    fn visit_new_expression(&mut self, expression: &NewExpression<'ast>) {
        if self.include_local
            && matches!(expression.callee.get_inner_expression(), Expression::Identifier(id) if id.name == "Vue")
            && let Some(options) = expression
                .arguments
                .first()
                .and_then(|arg| arg.as_expression())
                .and_then(|value| object_from_expression(value, self.bindings))
        {
            self.found(options);
        }
        walk::walk_new_expression(self, expression);
    }

    #[inline]
    fn visit_call_expression(&mut self, call: &CallExpression<'ast>) {
        if let Some(object) = object_from_call(call, self.bindings)
            .or_else(|| registered_component(call, self.bindings))
        {
            self.found(object);
        } else if self.include_local {
            let recognized = match call.callee.get_inner_expression() {
                Expression::Identifier(id) => matches!(id.name.as_str(), "defineNuxtComponent" | "createApp"),
                callee => callee.as_member_expression().is_some_and(|member| {
                    member.static_property_name() == Some("mixin") ||
                    (member.static_property_name() == Some("extend") && matches!(member.object().get_inner_expression(), Expression::Identifier(id) if id.name == "Vue"))
                }),
            };
            if recognized
                && let Some(object) = call
                    .arguments
                    .last()
                    .and_then(|arg| arg.as_expression())
                    .and_then(|value| object_from_expression(value, self.bindings))
            {
                self.found(object);
            }
        }
        walk::walk_call_expression(self, call);
    }
}

#[cfg(test)]
mod tests;
