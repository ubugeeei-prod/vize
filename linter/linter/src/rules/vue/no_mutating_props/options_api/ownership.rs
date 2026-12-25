//! Standalone factories are owned by their actual Vue import at each call.

use crate::rules::script::component_bindings::{ComponentBindings, ImportKind};
use oxc_ast::{
    AstKind,
    ast::{Expression, ObjectExpression},
};
use oxc_semantic::Semantic;
use vize_shared_lib::FxHashSet;

pub(super) fn options<'a>(
    semantic: &Semantic<'a>,
    allow_default: bool,
) -> Vec<&'a ObjectExpression<'a>> {
    let mut bindings = ComponentBindings::new(semantic);
    let mut seen = FxHashSet::default();
    let mut options = Vec::new();
    for node in semantic.nodes().iter() {
        let object = match node.kind() {
            AstKind::CallExpression(call) if vue_factory(&bindings, &call.callee) => call
                .arguments
                .first()
                .and_then(|argument| argument.as_expression())
                .and_then(|value| bindings.object(value)),
            // Preserve literal SFC default ownership; a bare exported alias or
            // standalone configuration does not acquire component provenance.
            AstKind::ExportDefaultDeclaration(export) if allow_default => match export
                .declaration
                .as_expression()
                .map(Expression::get_inner_expression)
            {
                Some(Expression::ObjectExpression(object)) => Some(object.as_ref()),
                _ => None,
            },
            _ => None,
        };
        if let Some(object) = object
            && seen.insert(object.span)
        {
            options.push(object);
        }
    }
    options
}

fn vue_factory(bindings: &ComponentBindings<'_, '_>, callee: &Expression<'_>) -> bool {
    let callee = callee.get_inner_expression();
    if let Expression::Identifier(identifier) = callee {
        return bindings.import(identifier).is_some_and(|import| import.source=="vue"
            && matches!(import.kind,ImportKind::Named(specifier) if specifier.imported.name()=="defineComponent"));
    }
    let Some(member) = callee.as_member_expression() else {
        return false;
    };
    if member.static_property_name() != Some("defineComponent") {
        return false;
    }
    let Expression::Identifier(identifier) = member.object().get_inner_expression() else {
        return false;
    };
    bindings.import(identifier).is_some_and(|import| {
        import.source == "vue" && matches!(import.kind, ImportKind::Namespace)
    })
}
