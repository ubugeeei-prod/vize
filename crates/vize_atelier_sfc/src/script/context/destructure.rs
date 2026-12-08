//! Binding metadata for ordinary JavaScript destructures. The disabled props
//! mode follows Vue's macro, nested-pattern and rest classifications.

use oxc_ast::ast::{BindingPattern, Expression, ObjectPattern, VariableDeclarationKind};
use vize_carton::ToCompactString;

use super::helpers::{infer_binding_type, is_call_of, register_binding_pattern};
use crate::types::{BindingMetadata, BindingType, PropsDestructure};

impl super::ScriptCompileContext {
    pub(super) fn register_destructure(
        &mut self,
        pattern: &BindingPattern<'_>,
        init: Option<&Expression<'_>>,
        kind: VariableDeclarationKind,
        mode: PropsDestructure,
    ) {
        let is_const = kind == VariableDeclarationKind::Const;
        if init.is_some_and(|init| matches!(init.get_inner_expression(), Expression::CallExpression(call)
            if is_call_of(call, "withDefaults") || (mode == PropsDestructure::False && is_call_of(call, "defineProps"))))
            && let BindingPattern::ObjectPattern(object) = pattern
        {
            object_pattern(&mut self.bindings, object, is_const, true);
            return;
        }
        let binding = init
            .map(|init| infer_binding_type(init, kind))
            .unwrap_or(if is_const {
                BindingType::SetupConst
            } else {
                BindingType::SetupLet
            });
        register_binding_pattern(&mut self.bindings, pattern, binding);
    }
}

fn object_pattern(
    bindings: &mut BindingMetadata,
    object: &ObjectPattern<'_>,
    is_const: bool,
    macro_local: bool,
) {
    for property in &object.properties {
        value_pattern(bindings, &property.value, is_const, macro_local);
    }
    if let Some(rest) = &object.rest {
        register_binding_pattern(
            bindings,
            &rest.argument,
            if is_const {
                BindingType::SetupConst
            } else {
                BindingType::SetupLet
            },
        );
    }
}

fn value_pattern(
    bindings: &mut BindingMetadata,
    pattern: &BindingPattern<'_>,
    is_const: bool,
    macro_local: bool,
) {
    match pattern {
        BindingPattern::BindingIdentifier(id) => {
            let kind = if !is_const {
                BindingType::SetupLet
            } else if macro_local {
                BindingType::SetupConst
            } else {
                BindingType::SetupMaybeRef
            };
            bindings.bindings.insert(id.name.to_compact_string(), kind);
        }
        BindingPattern::ObjectPattern(object) => object_pattern(bindings, object, is_const, false),
        BindingPattern::ArrayPattern(array) => {
            for element in array.elements.iter().flatten() {
                value_pattern(bindings, element, is_const, false);
            }
            if let Some(rest) = &array.rest {
                register_binding_pattern(
                    bindings,
                    &rest.argument,
                    if is_const {
                        BindingType::SetupConst
                    } else {
                        BindingType::SetupLet
                    },
                );
            }
        }
        BindingPattern::AssignmentPattern(assignment) => {
            value_pattern(bindings, &assignment.left, is_const, macro_local)
        }
    }
}
