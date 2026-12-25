//! Helper functions for script compilation.
//!
//! Helpers used by the parsing and props extraction logic.

use oxc_ast::ast::{
    BindingPattern, CallExpression, Expression, ImportDeclaration, VariableDeclarationKind,
};
use oxc_span::GetSpan;

use crate::types::{BindingMetadata, BindingType};
use vize_ir_l2::framework::vue::{direct_callee, is_builtin_macro};

use super::super::MacroCall;
use vize_carton::{CompactString, String, ToCompactString};

pub(super) fn named_import_binding(source: &str, vapor: bool) -> BindingType {
    if vapor && source == "vue" {
        BindingType::SetupConst
    } else {
        BindingType::SetupMaybeRef
    }
}

/// The source text covered by `span`, or `""` if it falls outside `source`.
pub(super) fn span_text(source: &str, span: oxc_span::Span) -> &str {
    source
        .get(span.start as usize..span.end as usize)
        .unwrap_or_default()
}

/// Extract macro call from expression
pub(super) fn extract_macro_from_expr(
    expr: &Expression<'_>,
    source: &str,
) -> Option<(String, MacroCall)> {
    if let Expression::CallExpression(call) = expr.get_inner_expression() {
        let callee_name = get_callee_name(call)?;

        if is_builtin_macro(&callee_name) {
            let type_args = extract_type_args_from_call(call, source);
            let args = extract_args_from_call(call, source);

            return Some((
                callee_name,
                MacroCall::new(
                    call.span.start as usize,
                    call.span.end as usize,
                    args,
                    type_args,
                    None,
                ),
            ));
        }
    }
    None
}

/// Return the statically declared top-level keys from a runtime `defineProps` call.
///
/// Nested option objects and spread operands deliberately contribute no keys.
pub(super) fn runtime_prop_keys(call: &CallExpression<'_>, source: &str) -> Vec<CompactString> {
    call.arguments
        .first()
        .map(|argument| crate::script::get_object_or_array_argument_keys(argument, source))
        .unwrap_or_default()
}

/// Infer binding type from initializer
pub(super) fn infer_binding_type(
    init: &Expression<'_>,
    kind: VariableDeclarationKind,
) -> BindingType {
    // Check for macro calls
    if let Expression::CallExpression(call) = init
        && let Some(name) = get_callee_name(call)
    {
        match name.as_str() {
            // defineProps binding is the props OBJECT, not a prop - treat as SetupReactiveConst
            // Individual prop names are registered separately as Props bindings
            "defineProps" => return BindingType::SetupReactiveConst,
            "ref" | "shallowRef" | "customRef" | "toRef" | "useTemplateRef" => {
                return BindingType::SetupRef;
            }
            "computed" | "toRefs" => return BindingType::SetupRef,
            "reactive" | "shallowReactive" => return BindingType::SetupReactiveConst,
            "defineModel" => return BindingType::SetupRef,
            _ => {}
        }
    }

    // Check for withDefaults - the binding is the props OBJECT
    if let Expression::CallExpression(call) = init
        && is_call_of(call, "withDefaults")
    {
        return BindingType::SetupReactiveConst;
    }

    // Check for literal values
    if is_literal(init) && kind == VariableDeclarationKind::Const {
        return BindingType::LiteralConst;
    }

    // Arrow functions, function expressions, object literals, and array literals
    // are SetupConst when declared with const (they are never refs)
    if matches!(
        init,
        Expression::ArrowFunctionExpression(_)
            | Expression::FunctionExpression(_)
            | Expression::ObjectExpression(_)
            | Expression::ArrayExpression(_)
    ) && kind == VariableDeclarationKind::Const
    {
        return BindingType::SetupConst;
    }

    match kind {
        VariableDeclarationKind::Const => BindingType::SetupMaybeRef,
        VariableDeclarationKind::Let | VariableDeclarationKind::Var => BindingType::SetupLet,
        VariableDeclarationKind::Using | VariableDeclarationKind::AwaitUsing => {
            BindingType::SetupConst
        }
    }
}

/// Get callee name from call expression
pub(super) fn get_callee_name(call: &CallExpression<'_>) -> Option<String> {
    direct_callee(call).map(|id| id.name.to_compact_string())
}

/// Check if call is of given name
pub(super) fn is_call_of(call: &CallExpression<'_>, name: &str) -> bool {
    direct_callee(call).is_some_and(|id| id.name.as_str() == name)
}

/// Extract type arguments from call expression
pub(super) fn extract_type_args_from_call(
    call: &CallExpression<'_>,
    source: &str,
) -> Option<String> {
    call.type_arguments.as_ref().map(|params| {
        let start = params.span.start as usize;
        let end = params.span.end as usize;
        // Remove the < and > from the type args
        let type_str = source.get(start..end).unwrap_or_default();
        let inner = type_str.strip_prefix('<').and_then(|s| s.strip_suffix('>'));
        String::from(inner.unwrap_or(type_str))
    })
}

/// Extract arguments from call expression as string
pub(super) fn extract_args_from_call(call: &CallExpression<'_>, source: &str) -> String {
    if call.arguments.is_empty() {
        return String::default();
    }

    let first_start = call.arguments.first().map(|a| a.span().start).unwrap_or(0);
    let last_end = call.arguments.last().map(|a| a.span().end).unwrap_or(0);

    if first_start < last_end {
        String::from(
            source
                .get(first_start as usize..last_end as usize)
                .unwrap_or_default(),
        )
    } else {
        String::default()
    }
}

/// Check if expression is a literal
pub(super) fn is_literal(expr: &Expression<'_>) -> bool {
    match unwrap_type_only_wrappers(expr) {
        Expression::StringLiteral(_)
        | Expression::NumericLiteral(_)
        | Expression::BooleanLiteral(_)
        | Expression::NullLiteral(_)
        | Expression::BigIntLiteral(_) => true,
        // Template literals are only literal if they have no expressions (e.g., `hello`)
        // Template literals with expressions (e.g., `${x}`) depend on runtime values
        Expression::TemplateLiteral(tl) => tl.expressions.is_empty(),
        _ => false,
    }
}

/// Check if an import declaration is type-only
pub(super) fn is_import_type_only(import_decl: &ImportDeclaration<'_>, source: &str) -> bool {
    let span = import_decl.span();
    let start = span.start as usize;
    let end = span.end as usize;
    if start >= end {
        return false;
    }
    source
        .get(start..end)
        .is_some_and(|raw| raw.trim_start().starts_with("import type"))
}

pub(super) fn macro_binding_name(id: &BindingPattern<'_>) -> Option<String> {
    match id {
        BindingPattern::BindingIdentifier(id) => Some(id.name.to_compact_string()),
        BindingPattern::ArrayPattern(pattern) => pattern
            .elements
            .first()
            .and_then(|elem| elem.as_ref())
            .and_then(simple_binding_name),
        _ => None,
    }
}

pub(super) fn register_binding_pattern(
    bindings: &mut BindingMetadata,
    pattern: &BindingPattern<'_>,
    binding_type: BindingType,
) {
    match pattern {
        BindingPattern::BindingIdentifier(id) => {
            bindings
                .bindings
                .insert(id.name.to_compact_string(), binding_type);
        }
        BindingPattern::ObjectPattern(object) => {
            for property in object.properties.iter() {
                register_binding_pattern(bindings, &property.value, binding_type);
            }
            if let Some(rest) = &object.rest {
                register_binding_pattern(bindings, &rest.argument, binding_type);
            }
        }
        BindingPattern::ArrayPattern(array) => {
            for element in array.elements.iter().flatten() {
                register_binding_pattern(bindings, element, binding_type);
            }
            if let Some(rest) = &array.rest {
                register_binding_pattern(bindings, &rest.argument, binding_type);
            }
        }
        BindingPattern::AssignmentPattern(assign) => {
            register_binding_pattern(bindings, &assign.left, binding_type);
        }
    }
}

fn simple_binding_name(id: &BindingPattern<'_>) -> Option<String> {
    match id {
        BindingPattern::BindingIdentifier(id) => Some(id.name.to_compact_string()),
        BindingPattern::AssignmentPattern(pattern) => simple_binding_name(&pattern.left),
        _ => None,
    }
}

/// Strip type-only wrappers (`as`, `satisfies`, `!`, parentheses), matching
/// Vue's `unwrapTSNode`: `const HREF = "#main" satisfies Href` is as literal
/// as `const HREF = "#main"`.
fn unwrap_type_only_wrappers<'e, 'a>(mut expr: &'e Expression<'a>) -> &'e Expression<'a> {
    loop {
        expr = match expr {
            Expression::ParenthesizedExpression(inner) => &inner.expression,
            Expression::TSAsExpression(inner) => &inner.expression,
            Expression::TSSatisfiesExpression(inner) => &inner.expression,
            Expression::TSNonNullExpression(inner) => &inner.expression,
            _ => return expr,
        };
    }
}

impl super::ScriptCompileContext {
    /// Register a macro call
    pub(super) fn register_macro(
        &mut self,
        name: &str,
        call: MacroCall,
        runtime_prop_keys: &[vize_carton::CompactString],
    ) {
        match name {
            "defineProps" => {
                // Extract prop names and add to bindings
                self.extract_props_bindings(&call, runtime_prop_keys);
                self.macros.define_props = Some(call);
            }
            "defineEmits" => self.macros.define_emits = Some(call),
            "defineExpose" => self.macros.define_expose = Some(call),
            "defineOptions" => self.macros.define_options = Some(call),
            "defineSlots" => self.macros.define_slots = Some(call),
            "defineModel" => self.macros.define_models.push(call),
            "withDefaults" => {
                // Note: Props are extracted from the inner defineProps call
                // in the separate withDefaults handling block in process_statement
                self.macros.with_defaults = Some(call);
            }
            _ => {}
        }
    }
}
