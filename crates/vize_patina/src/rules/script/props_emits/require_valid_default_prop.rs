//! script/require-valid-default-prop
//!
//! Require a prop's `default` value to be valid for its declared runtime type.
//!
//! Vue applies a prop's `default` when the parent omits the prop. The default
//! must agree with the declared `type`, otherwise the component renders a value
//! the type contract forbids:
//!
//! * a scalar type with a mismatched literal — `type: Number, default: 'x'`,
//!   `type: Boolean, default: 0` — silently feeds the wrong kind of value, and
//! * an `Object` / `Array` type with a literal default — `default: {}`,
//!   `default: []` — shares one mutable instance across every component using
//!   the component, so Vue requires a **factory function**
//!   (`default: () => ({})`) instead.
//!
//! A function default is always accepted: it is the factory Vue calls per
//! instance, and its return value cannot be checked statically. A default whose
//! kind cannot be determined (an identifier, a call expression, …) is left
//! alone. A prop whose declared `type` is not one of the native constructors
//! (`String`, `Number`, `Boolean`, `Array`, `Object`, `Function`, `Symbol`,
//! `BigInt`) — e.g. an imported `PropType` or a custom class — is also skipped,
//! since its valid defaults cannot be known.
//!
//! Covers the Options API object form (`props: { x: { type, default } }`),
//! including `defineComponent({...})` and same-file identifier-bound
//! options/props objects, the `<script setup>` runtime form
//! `defineProps({ ... })`, `defineModel` options, `withDefaults(...)`, and
//! defaults written in a props destructure. The array shorthand carries no
//! default and is not checked.
//!
//! Port of [`vue/require-valid-default-prop`](https://eslint.vuejs.org/rules/require-valid-default-prop.html).
//!
//! ## Examples
//!
//! ### Invalid
//! ```ts
//! export default {
//!   props: {
//!     count: { type: Number, default: '0' },     // string default for Number
//!     enabled: { type: Boolean, default: 1 },     // non-boolean default for Boolean
//!     items: { type: Array, default: [] },        // literal must be a factory
//!     config: { type: Object, default: {} }       // literal must be a factory
//!   }
//! }
//! ```
//!
//! ### Valid
//! ```ts
//! export default {
//!   props: {
//!     count: { type: Number, default: 0 },
//!     enabled: { type: Boolean, default: false },
//!     items: { type: Array, default: () => [] },
//!     config: { type: Object, default: () => ({}) },
//!     label: { type: [String, Number], default: '' }
//!   }
//! }
//! ```

use oxc_ast::ast::{
    ArrowFunctionBody, Expression, ObjectExpression, ObjectPropertyKind, Program, PropertyKey,
    Statement,
};
use oxc_span::GetSpan;

use vize_l0::CompactString;

use super::super::{ScriptLintResult, ScriptRule, ScriptRuleMeta, SfcScriptContext};
use super::props_source::{PropDescriptor, collect_runtime_props};
use crate::diagnostic::{LintDiagnostic, Severity};

mod macros;

static META: ScriptRuleMeta = ScriptRuleMeta {
    name: "script/require-valid-default-prop",
    description: "Require a prop's default value to be valid for its declared type",
    default_severity: Severity::Error,
};

/// The native constructor types Vue recognizes for runtime prop validation.
const NATIVE_TYPES: [&str; 8] = [
    "String", "Number", "Boolean", "Function", "Object", "Array", "Symbol", "BigInt",
];

/// Declared types whose only acceptable default is a factory function: a literal
/// `Object`/`Array` would be shared across instances, and a `Function` prop's
/// value is the function itself.
const FUNCTION_VALUE_TYPES: [&str; 3] = ["Function", "Object", "Array"];

/// Require a prop's `default` to be valid for its declared type.
pub struct RequireValidDefaultProp;

impl ScriptRule for RequireValidDefaultProp {
    fn meta(&self) -> &'static ScriptRuleMeta {
        &META
    }

    #[inline]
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
        for props in collect_runtime_props(program) {
            for prop in props.object_props() {
                check_prop(prop, offset, result);
            }
        }
        macros::check_setup_defaults(program, source, offset, sfc.resolved_type_world, result);
    }
}

/// The value-type a default expression denotes, mirroring Vue's runtime
/// `typeof`/constructor check. `None` means the kind cannot be determined
/// statically (an identifier, a call, …), so no validation is attempted.
#[derive(Clone, Copy, PartialEq, Eq)]
enum DefaultKind {
    /// A literal of a native scalar/reference type (`"x"`, `0`, `true`, `[]`,
    /// `{}`, `1n`).
    Value(&'static str),
    /// A function (`function () {}` / `() => …`): the factory Vue calls.
    Function(Option<&'static str>),
}

/// Where a default expression is written. Destructuring initializers are not
/// factories: a function there is the value, and an object or array literal
/// that matches the type is accepted.
enum DefaultSite {
    Property,
    Assignment,
}

/// Validate the `default` of a single object-descriptor prop against its `type`.
fn check_prop(prop: PropDescriptor<'_>, offset: usize, result: &mut ScriptLintResult) {
    // Only an object descriptor can carry both `type` and `default`. A shorthand
    // value (`name: String`) declares no default, so there is nothing to check.
    let Expression::ObjectExpression(descriptor) = prop.value.get_inner_expression() else {
        return;
    };
    validate_descriptor(prop.name, descriptor, offset, result);
}

fn validate_descriptor(
    name: &str,
    descriptor: &ObjectExpression<'_>,
    offset: usize,
    result: &mut ScriptLintResult,
) {
    let Some(default_value) = descriptor_member(descriptor, "default") else {
        return;
    };
    let Some(type_value) = descriptor_member(descriptor, "type") else {
        return;
    };
    let type_names = native_type_names(type_value);
    validate_default(
        name,
        &type_names,
        default_value,
        DefaultSite::Property,
        offset,
        result,
    );
}

fn validate_default(
    name: &str,
    type_names: &[&'static str],
    default_value: &Expression<'_>,
    site: DefaultSite,
    offset: usize,
    result: &mut ScriptLintResult,
) {
    if type_names.is_empty() {
        return;
    }
    let Some(default_kind) = default_kind(default_value) else {
        return;
    };
    match default_kind {
        DefaultKind::Function(return_type) => {
            if type_names.contains(&"Function") {
                return;
            }
            if matches!(site, DefaultSite::Assignment) {
                report(name, default_value, type_names, true, offset, result);
                return;
            }
            let Some(return_type) = return_type else {
                return;
            };
            if type_names.contains(&return_type) {
                return;
            }
            report(name, default_value, type_names, true, offset, result);
        }
        DefaultKind::Value(value_type) => {
            let matches_type = type_names.contains(&value_type);
            let factory_only = FUNCTION_VALUE_TYPES.contains(&value_type);
            if matches_type && (matches!(site, DefaultSite::Assignment) || !factory_only) {
                return;
            }
            report(
                name,
                default_value,
                type_names,
                matches!(site, DefaultSite::Assignment),
                offset,
                result,
            );
        }
    }
}

/// The default value's [`DefaultKind`], or `None` if it cannot be determined.
fn default_kind(expression: &Expression<'_>) -> Option<DefaultKind> {
    match expression.get_inner_expression() {
        Expression::StringLiteral(_) | Expression::TemplateLiteral(_) => {
            Some(DefaultKind::Value("String"))
        }
        Expression::NumericLiteral(_) => Some(DefaultKind::Value("Number")),
        Expression::BooleanLiteral(_) => Some(DefaultKind::Value("Boolean")),
        Expression::BigIntLiteral(_) => Some(DefaultKind::Value("BigInt")),
        Expression::ArrayExpression(_) => Some(DefaultKind::Value("Array")),
        Expression::ObjectExpression(_) => Some(DefaultKind::Value("Object")),
        Expression::FunctionExpression(function) => Some(DefaultKind::Function(
            function
                .body
                .as_ref()
                .and_then(|body| returned_kind(&body.statements)),
        )),
        Expression::ArrowFunctionExpression(arrow) => {
            Some(DefaultKind::Function(match &arrow.body {
                ArrowFunctionBody::FunctionBody(body) => returned_kind(&body.statements),
                body => body.as_expression().and_then(value_kind),
            }))
        }
        _ => None,
    }
}

/// The declared native constructor types of a `type` value: a single
/// constructor (`Number`) or the native entries of a `[...]` union
/// (`[String, Number]`). Non-native and non-identifier entries are dropped.
fn native_type_names(type_value: &Expression<'_>) -> Vec<&'static str> {
    match type_value.get_inner_expression() {
        Expression::Identifier(identifier) => {
            native_type(identifier.name.as_str()).into_iter().collect()
        }
        Expression::ArrayExpression(array) => array
            .elements
            .iter()
            .filter_map(|element| match element.as_expression() {
                Some(expression) => match expression.get_inner_expression() {
                    Expression::Identifier(identifier) => native_type(identifier.name.as_str()),
                    _ => None,
                },
                _ => None,
            })
            .collect(),
        _ => Vec::new(),
    }
}

fn returned_kind(statements: &[Statement<'_>]) -> Option<&'static str> {
    statements.iter().find_map(|statement| match statement {
        Statement::ReturnStatement(statement) => statement.argument.as_ref().and_then(value_kind),
        Statement::ExpressionStatement(statement) => value_kind(&statement.expression),
        _ => None,
    })
}

fn value_kind(value: &Expression<'_>) -> Option<&'static str> {
    match default_kind(value) {
        Some(DefaultKind::Value(kind)) => Some(kind),
        _ => None,
    }
}

/// The canonical `'static` spelling of a native constructor name, or `None` if
/// `name` is not one of Vue's native prop types.
fn native_type(name: &str) -> Option<&'static str> {
    NATIVE_TYPES.into_iter().find(|native| *native == name)
}

/// The value of a named member of a prop-descriptor object, if present.
fn descriptor_member<'a>(
    descriptor: &'a ObjectExpression<'a>,
    key: &str,
) -> Option<&'a Expression<'a>> {
    descriptor.properties.iter().find_map(|property| {
        let ObjectPropertyKind::ObjectProperty(property) = property else {
            return None;
        };
        if property.key.is_computed() || property_key_name(&property.key) != Some(key) {
            return None;
        }
        Some(&property.value)
    })
}

/// Emit the diagnostic for an invalid default, naming the expected type(s).
///
/// Factory-only declared types (`Object`/`Array`/`Function`) are reported as
/// `function`, matching Vue's requirement that they use a factory; other types
/// are listed verbatim. The set is joined with " or " and lowercased.
fn report(
    name: &str,
    default_value: &Expression<'_>,
    type_names: &[&'static str],
    factory_return: bool,
    offset: usize,
    result: &mut ScriptLintResult,
) {
    let span = default_value.span();
    let start = offset as u32 + span.start;
    let end = offset as u32 + span.end;

    let expected = expected_types(type_names, factory_return);

    let mut message = CompactString::with_capacity(name.len() + expected.len() + 48);
    message.push_str("Type of the default value for '");
    message.push_str(name);
    message.push_str("' prop must be a ");
    message.push_str(&expected);
    message.push('.');

    let mut help = CompactString::with_capacity(expected.len() + 56);
    help.push_str("Make the default a ");
    help.push_str(&expected);
    help.push_str(" (use a factory like `() => ({})` for Object/Array props).");

    let diagnostic = LintDiagnostic::error(META.name, message, start, end)
        .with_label("default does not match the declared type", start, end)
        .with_help(help);
    result.add_diagnostic(diagnostic);
}

/// The expected-type wording: declared types with the factory-only ones mapped
/// to `function`, joined with " or " and lowercased (`"string or number"`,
/// `"function"`).
fn expected_types(type_names: &[&'static str], factory_return: bool) -> CompactString {
    let mut seen: Vec<&str> = Vec::with_capacity(type_names.len());
    for name in type_names {
        let mapped = if !factory_return && FUNCTION_VALUE_TYPES.contains(name) {
            "function"
        } else {
            *name
        };
        if !seen.contains(&mapped) {
            seen.push(mapped);
        }
    }

    let mut joined = CompactString::default();
    for (index, name) in seen.iter().enumerate() {
        if index > 0 {
            joined.push_str(" or ");
        }
        joined.push_str(name);
    }
    joined.to_lowercase()
}

fn property_key_name<'a>(key: &'a PropertyKey<'a>) -> Option<&'a str> {
    match key {
        PropertyKey::StaticIdentifier(identifier) => Some(identifier.name.as_str()),
        PropertyKey::StringLiteral(string) | PropertyKey::StaticStringLiteral(string) => {
            Some(crate::string_literal::text(string))
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests;
