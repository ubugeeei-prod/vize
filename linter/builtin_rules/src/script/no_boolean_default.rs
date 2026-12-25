//! script/no-boolean-default
//!
//! Disallow a `default` on a Boolean prop.
//!
//! HTML boolean attributes and Vue Boolean props already default to `false`, so
//! declaring an explicit `default` on a `type: Boolean` prop is redundant and
//! confusing — especially `default: true`, which silently inverts the usual
//! "absent means false" expectation.
//!
//! This is scoped to the Options API `props` *object* form. For each prop whose
//! declaration object has `type: Boolean` (the `Boolean` constructor, exactly)
//! and also carries a `default` property, the `default` property is reported.
//! Props whose `type` is an array union (e.g. `[Boolean, String]`) or any
//! non-`Boolean` constructor are left alone — only an unambiguous Boolean prop is
//! flagged.
//!
//! ## Examples
//!
//! ### Invalid
//! ```ts
//! export default {
//!   props: {
//!     // Boolean props already default to false; an explicit default is confusing.
//!     disabled: { type: Boolean, default: true },
//!     checked: { type: Boolean, default: false }
//!   }
//! }
//! ```
//!
//! ### Valid
//! ```ts
//! export default {
//!   props: {
//!     // No explicit default: defaults to false.
//!     disabled: { type: Boolean },
//!     disabled2: Boolean,
//!     // Union type may legitimately need a default.
//!     value: { type: [Boolean, String], default: '' },
//!     // Non-Boolean prop.
//!     count: { type: Number, default: 0 }
//!   }
//! }
//! ```

use super::{ScriptLintResult, ScriptRule, ScriptRuleMeta, SfcScriptContext};
use oxc_ast::ast::{
    Argument, BindingPattern, CallExpression, ExportDefaultDeclarationKind, Expression,
    ObjectExpression, ObjectProperty, ObjectPropertyKind, Program, PropertyKey, Statement,
};
use oxc_ast_visit::{Visit, walk::walk_call_expression};
use oxc_span::GetSpan;
use vize_linter_rule::diagnostic::{LintDiagnostic, Severity};
use vize_shared_lib::config::BooleanDefaultPolicy;
use vize_shared_lib::{FxHashMap, FxHashSet};

use super::props_emits::typed_prop_defaults::{collect_setup_props_with_types, is_false_literal};

static META: ScriptRuleMeta = ScriptRuleMeta {
    name: "script/no-boolean-default",
    description: "Disallow a default on a Boolean prop",
    default_severity: Severity::Warning,
};

/// Disallow a `default` on a Boolean prop.
pub struct NoBooleanDefault;

impl NoBooleanDefault {
    /// Select the Boolean default policy without changing the original unit rule.
    pub fn configured(policy: BooleanDefaultPolicy) -> impl ScriptRule {
        ConfiguredNoBooleanDefault(policy)
    }
}

struct ConfiguredNoBooleanDefault(BooleanDefaultPolicy);

impl ScriptRule for ConfiguredNoBooleanDefault {
    fn meta(&self) -> &'static ScriptRuleMeta {
        &META
    }
    fn uses_ast(&self) -> bool {
        true
    }
    fn check_program<'a>(
        &self,
        program: &'a Program<'a>,
        source: &str,
        offset: usize,
        result: &mut ScriptLintResult,
    ) {
        check(
            program,
            source,
            offset,
            SfcScriptContext::default(),
            result,
            self.0,
        );
    }
    fn check_program_with_sfc<'a>(
        &self,
        program: &'a Program<'a>,
        source: &str,
        offset: usize,
        sfc: SfcScriptContext<'_>,
        result: &mut ScriptLintResult,
    ) {
        check(program, source, offset, sfc, result, self.0);
    }
}

impl ScriptRule for NoBooleanDefault {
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
        self.check_program_with_sfc(program, source, offset, SfcScriptContext::default(), result);
    }

    fn check_program_with_sfc<'a>(
        &self,
        program: &'a Program<'a>,
        source: &str,
        offset: usize,
        sfc: SfcScriptContext<'_>,
        result: &mut ScriptLintResult,
    ) {
        check(
            program,
            source,
            offset,
            sfc,
            result,
            BooleanDefaultPolicy::NoDefault,
        );
    }
}

fn check<'a>(
    program: &'a Program<'a>,
    source: &str,
    offset: usize,
    sfc: SfcScriptContext<'_>,
    result: &mut ScriptLintResult,
    policy: BooleanDefaultPolicy,
) {
    let mut seen = FxHashSet::default();
    if let Some(options) = find_component_options(program) {
        check_component_options(options, offset, result, policy);
        seen.insert(options.span().start);
    }
    let mut visitor = DefineComponentVisitor {
        offset,
        result,
        seen: &mut seen,
        policy,
    };
    visitor.visit_program(program);
    let sibling = sfc.sibling_program.zip(sfc.sibling_offset);
    for declaration in
        collect_setup_props_with_types(program, source, offset, sibling, sfc.resolved_type_world)
    {
        if let Some(props) = declaration.runtime {
            check_setup_props_object(props, &declaration, offset, result, policy);
        }
        for prop in &declaration.typed {
            if !prop.boolean {
                continue;
            }
            for (default, default_offset) in declaration
                .boolean_default_spans(&prop.name, policy == BooleanDefaultPolicy::DefaultFalse)
            {
                report(default, default_offset, result, policy);
            }
        }
    }
}

fn check_component_options(
    options: &ObjectExpression<'_>,
    offset: usize,
    result: &mut ScriptLintResult,
    policy: BooleanDefaultPolicy,
) {
    if let Some(props) = find_props_object(options) {
        check_props_object(props, offset, result, policy);
    }
}

struct DefineComponentVisitor<'rule, 'seen> {
    offset: usize,
    result: &'rule mut ScriptLintResult,
    seen: &'seen mut FxHashSet<u32>,
    policy: BooleanDefaultPolicy,
}

impl<'a> Visit<'a> for DefineComponentVisitor<'_, '_> {
    skip_type_syntax!('a);

    fn visit_call_expression(&mut self, call: &CallExpression<'a>) {
        if let Expression::Identifier(callee) = &call.callee
            && matches!(callee.name.as_str(), "defineComponent" | "_defineComponent")
            && let Some(Argument::ObjectExpression(options)) = call.arguments.first()
            && self.seen.insert(options.span().start)
        {
            check_component_options(options, self.offset, self.result, self.policy);
        }
        walk_call_expression(self, call);
    }
}

/// Walk each prop in the `props` object; report the `default` of any prop whose
/// declaration object is `{ type: Boolean, ..., default: ... }`.
fn check_props_object(
    props: &ObjectExpression<'_>,
    offset: usize,
    result: &mut ScriptLintResult,
    policy: BooleanDefaultPolicy,
) {
    for property in &props.properties {
        let ObjectPropertyKind::ObjectProperty(property) = property else {
            continue;
        };
        if property.computed {
            continue;
        }
        // Only object-form prop declarations can carry both `type` and `default`.
        let Expression::ObjectExpression(declaration) = &property.value else {
            continue;
        };
        if !prop_type_is_boolean(declaration) {
            continue;
        }
        report_runtime_defaults(declaration, offset, result, policy);
    }
}

fn check_setup_props_object(
    props: &ObjectExpression<'_>,
    declaration: &super::props_emits::typed_prop_defaults::SetupPropsDeclaration<'_>,
    offset: usize,
    result: &mut ScriptLintResult,
    policy: BooleanDefaultPolicy,
) {
    for property in &props.properties {
        let ObjectPropertyKind::ObjectProperty(property) = property else {
            continue;
        };
        if property.computed {
            continue;
        }
        let Some(name) = property_key_name(&property.key) else {
            continue;
        };
        let value = property.value.get_inner_expression();
        let boolean = matches!(value, Expression::Identifier(identifier) if identifier.name == "Boolean")
            || matches!(value, Expression::ObjectExpression(object) if prop_type_is_boolean(object));
        if !boolean {
            continue;
        }
        if let Expression::ObjectExpression(object) = value {
            report_runtime_defaults(object, offset, result, policy);
        }
        for (default, default_offset) in
            declaration.boolean_default_spans(name, policy == BooleanDefaultPolicy::DefaultFalse)
        {
            report(default, default_offset, result, policy);
        }
    }
}

/// Whether a prop declaration object has `type: Boolean` exactly — the `Boolean`
/// constructor identifier. An array union such as `[Boolean, String]` or any
/// other type expression returns `false`.
fn prop_type_is_boolean(declaration: &ObjectExpression<'_>) -> bool {
    let Some(type_property) = named_properties(declaration, "type").next() else {
        return false;
    };
    matches!(&type_property.value, Expression::Identifier(id) if id.name == "Boolean")
}

fn report_runtime_defaults(
    declaration: &ObjectExpression<'_>,
    offset: usize,
    result: &mut ScriptLintResult,
    policy: BooleanDefaultPolicy,
) {
    let mut defaults = named_properties(declaration, "default");
    if policy == BooleanDefaultPolicy::DefaultFalse {
        for default in defaults.filter(|property| !is_false_literal(&property.value)) {
            report(default.value.span(), offset, result, policy);
        }
    } else if let Some(default) = defaults.next() {
        report(default.value.span(), offset, result, policy);
    }
}

fn named_properties<'a>(
    object: &'a ObjectExpression<'a>,
    name: &'static str,
) -> impl Iterator<Item = &'a ObjectProperty<'a>> {
    object.properties.iter().filter_map(move |property| {
        let ObjectPropertyKind::ObjectProperty(property) = property else {
            return None;
        };
        (!property.computed && property_key_name(&property.key) == Some(name))
            .then_some(property.as_ref())
    })
}

fn report(
    span: oxc_span::Span,
    offset: usize,
    result: &mut ScriptLintResult,
    policy: BooleanDefaultPolicy,
) {
    let start = offset as u32 + span.start;
    let end = offset as u32 + span.end;
    if policy == BooleanDefaultPolicy::DefaultFalse {
        result.add_diagnostic(
            LintDiagnostic::warn(
                META.name,
                "Boolean prop should only be defaulted to false.",
                start,
                end,
            )
            .with_label("Only a false literal is permitted", start, end)
            .with_help("Use `false` as the default value or remove the default."),
        );
        return;
    }
    let diagnostic = LintDiagnostic::warn(
        META.name,
        "Unexpected default on a Boolean prop.",
        start,
        end,
    )
    .with_label("Boolean props already default to false", start, end)
    .with_help(
        "HTML boolean attributes and Vue Boolean props already default to `false`; \
         remove this `default` (an explicit `default: true` is especially confusing).",
    );
    result.add_diagnostic(diagnostic);
}

/// The `props` option resolved to its object form. Array-form `props` (e.g.
/// `['a', 'b']`) cannot carry a type/default and resolves to `None`.
fn find_props_object<'a>(options: &'a ObjectExpression<'a>) -> Option<&'a ObjectExpression<'a>> {
    for property in &options.properties {
        let ObjectPropertyKind::ObjectProperty(property) = property else {
            continue;
        };
        if property.computed {
            continue;
        }
        if matches!(property_key_name(&property.key), Some("props"))
            && let Expression::ObjectExpression(object) = &property.value
        {
            return Some(object);
        }
    }
    None
}

fn property_key_name<'a>(key: &'a PropertyKey<'a>) -> Option<&'a str> {
    match key {
        PropertyKey::StaticIdentifier(id) => Some(id.name.as_str()),
        PropertyKey::StringLiteral(string) => Some(string.value.as_str()),
        _ => None,
    }
}

// ---------------------------------------------------------------------------
// Component options resolution (export default / defineComponent).
//
// Mirrors the resolution in `no_arrow_functions_in_watch` / `no_dupe_keys`: a
// plain object, an identifier bound to one, or a `defineComponent(...)` wrapper,
// optionally through TS expression wrappers.
// ---------------------------------------------------------------------------

fn find_component_options<'a>(program: &'a Program<'a>) -> Option<&'a ObjectExpression<'a>> {
    let mut bindings: FxHashMap<&'a str, &'a ObjectExpression<'a>> = FxHashMap::default();

    for statement in program.body.iter() {
        let Statement::VariableDeclaration(declaration) = statement else {
            continue;
        };
        for declarator in &declaration.declarations {
            let Some(init) = declarator.init.as_ref() else {
                continue;
            };
            if let BindingPattern::BindingIdentifier(id) = &declarator.id
                && let Some(object) = options_from_expression(init, &bindings)
            {
                bindings.insert(id.name.as_str(), object);
            }
        }
    }

    for statement in program.body.iter() {
        let Statement::ExportDefaultDeclaration(export) = statement else {
            continue;
        };
        if let Some(object) = options_from_export(&export.declaration, &bindings) {
            return Some(object);
        }
    }

    None
}

fn options_from_export<'a>(
    declaration: &'a ExportDefaultDeclarationKind<'a>,
    bindings: &FxHashMap<&'a str, &'a ObjectExpression<'a>>,
) -> Option<&'a ObjectExpression<'a>> {
    match declaration {
        ExportDefaultDeclarationKind::ObjectExpression(object) => Some(object),
        ExportDefaultDeclarationKind::CallExpression(call) => options_from_call(call, bindings),
        ExportDefaultDeclarationKind::Identifier(identifier) => {
            bindings.get(identifier.name.as_str()).copied()
        }
        ExportDefaultDeclarationKind::ParenthesizedExpression(paren) => {
            options_from_expression(&paren.expression, bindings)
        }
        ExportDefaultDeclarationKind::TSAsExpression(ts_as) => {
            options_from_expression(&ts_as.expression, bindings)
        }
        ExportDefaultDeclarationKind::TSSatisfiesExpression(ts_satisfies) => {
            options_from_expression(&ts_satisfies.expression, bindings)
        }
        ExportDefaultDeclarationKind::TSNonNullExpression(ts_non_null) => {
            options_from_expression(&ts_non_null.expression, bindings)
        }
        _ => None,
    }
}

fn options_from_expression<'a>(
    expression: &'a Expression<'a>,
    bindings: &FxHashMap<&'a str, &'a ObjectExpression<'a>>,
) -> Option<&'a ObjectExpression<'a>> {
    match expression {
        Expression::ObjectExpression(object) => Some(object),
        Expression::CallExpression(call) => options_from_call(call, bindings),
        Expression::Identifier(identifier) => bindings.get(identifier.name.as_str()).copied(),
        Expression::ParenthesizedExpression(paren) => {
            options_from_expression(&paren.expression, bindings)
        }
        Expression::TSAsExpression(ts_as) => options_from_expression(&ts_as.expression, bindings),
        Expression::TSSatisfiesExpression(ts_satisfies) => {
            options_from_expression(&ts_satisfies.expression, bindings)
        }
        Expression::TSNonNullExpression(ts_non_null) => {
            options_from_expression(&ts_non_null.expression, bindings)
        }
        _ => None,
    }
}

fn options_from_call<'a>(
    call: &'a CallExpression<'a>,
    bindings: &FxHashMap<&'a str, &'a ObjectExpression<'a>>,
) -> Option<&'a ObjectExpression<'a>> {
    let Expression::Identifier(callee) = &call.callee else {
        return None;
    };
    if !matches!(callee.name.as_str(), "defineComponent" | "_defineComponent") {
        return None;
    }
    match call.arguments.first()? {
        Argument::ObjectExpression(object) => Some(object),
        Argument::Identifier(identifier) => bindings.get(identifier.name.as_str()).copied(),
        argument => argument
            .as_expression()
            .and_then(|expression| options_from_expression(expression, bindings)),
    }
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod configured_tests;
