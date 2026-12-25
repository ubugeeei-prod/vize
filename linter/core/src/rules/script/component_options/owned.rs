//! The computed-return rule's lexical component ownership, over shared nodes.

use oxc_ast::{
    AstKind,
    ast::{CallExpression, Expression, ObjectExpression, ObjectPropertyKind, Program},
};
use oxc_semantic::Semantic;
use oxc_span::Span;
use vize_shared_lib::FxHashSet;

use super::property_key_name;
use crate::rules::script::component_bindings::{ComponentBindings, FactoryValue, ImportKind};

pub(super) fn spans<'a>(
    program: &'a Program<'a>,
    source: &str,
    semantic: &Semantic<'a>,
) -> FxHashSet<Span> {
    let mut owner = Owner {
        bindings: ComponentBindings::new(semantic),
        seen: FxHashSet::default(),
    };
    let mut markers: Vec<_> = program
        .comments
        .iter()
        .filter(|comment| {
            comment
                .content_span()
                .source_text(source)
                .contains("@vue/component")
        })
        .map(|comment| comment.span)
        .collect();
    for node in semantic.nodes().iter() {
        match node.kind() {
            AstKind::ExportDefaultDeclaration(export) => {
                if let Some(object) = export
                    .declaration
                    .as_expression()
                    .and_then(|value| owner.bindings.object(value))
                {
                    owner.include(object);
                }
            }
            AstKind::CallExpression(call) => {
                if let Some(index) = owner.argument_index(call)
                    && let Some(object) = call
                        .arguments
                        .get(index)
                        .and_then(|arg| arg.as_expression())
                        .and_then(|value| owner.bindings.object(value))
                {
                    owner.include(object);
                }
            }
            AstKind::NewExpression(call) if owner.vue_constructor(&call.callee) => {
                if let Some(object) = call
                    .arguments
                    .first()
                    .and_then(|arg| arg.as_expression())
                    .and_then(|value| owner.bindings.object(value))
                {
                    owner.include(object);
                }
            }
            AstKind::ObjectExpression(object) => {
                let before = markers.len();
                markers.retain(|marker| {
                    !source
                        .get(marker.end as usize..object.span.start as usize)
                        .and_then(|gap| gap.split_once('\n'))
                        .is_some_and(|(_, rest)| !rest.contains('\n'))
                });
                if markers.len() < before {
                    owner.include(object);
                }
            }
            _ => {}
        }
    }
    owner.seen
}

struct Owner<'s, 'a> {
    bindings: ComponentBindings<'s, 'a>,
    seen: FxHashSet<Span>,
}

impl<'a> Owner<'_, 'a> {
    fn include(&mut self, root: &'a ObjectExpression<'a>) {
        let mut pending = vec![root];
        while let Some(object) = pending.pop() {
            if !self.seen.insert(object.span) {
                continue;
            }
            for property in &object.properties {
                match property {
                    ObjectPropertyKind::SpreadProperty(spread) => {
                        if let Some(parent) = self.bindings.object(&spread.argument) {
                            pending.push(parent);
                        }
                    }
                    ObjectPropertyKind::ObjectProperty(property) if !property.computed => {
                        match property_key_name(&property.key) {
                            Some("extends") => {
                                if let Some(parent) = self.bindings.object(&property.value) {
                                    pending.push(parent);
                                }
                            }
                            Some("mixins") => {
                                if let Expression::ArrayExpression(array) =
                                    property.value.get_inner_expression()
                                {
                                    for value in &array.elements {
                                        if let Some(parent) = value
                                            .as_expression()
                                            .and_then(|value| self.bindings.object(value))
                                        {
                                            pending.push(parent);
                                        }
                                    }
                                }
                            }
                            Some("components") => {
                                if let Some(children) = self.bindings.object(&property.value) {
                                    for child in &children.properties {
                                        if let ObjectPropertyKind::ObjectProperty(child) = child
                                            && let Some(child) = self.bindings.object(&child.value)
                                        {
                                            pending.push(child);
                                        }
                                    }
                                }
                            }
                            _ => {}
                        }
                    }
                    _ => {}
                }
            }
        }
    }

    fn argument_index(&mut self, call: &'a CallExpression<'a>) -> Option<usize> {
        let callee = call.callee.get_inner_expression();
        if let Expression::Identifier(identifier) = callee {
            if let Some(import) = self.bindings.import(identifier) {
                if matches!(import.source, "vue" | "@vue/composition-api")
                    && let ImportKind::Named(specifier) = import.kind
                {
                    let runtime = specifier.imported.name() == "defineComponent"
                        || specifier.imported.name() == "createApp";
                    let direct_macro = specifier.imported.name() == "defineOptions"
                        && identifier.name == "defineOptions"
                        && matches!(call.callee, Expression::Identifier(_));
                    if runtime || direct_macro {
                        return Some(0);
                    }
                }
                return None;
            }
            if let Some(FactoryValue::Export { source, name }) =
                self.bindings.factory_value(&call.callee)
                && matches!(source, "vue" | "@vue/composition-api")
                && matches!(name, "defineComponent" | "createApp")
            {
                return Some(0);
            }
            if identifier.name == "defineOptions" {
                return (matches!(call.callee, Expression::Identifier(_))
                    && self.bindings.symbol(identifier).is_none())
                .then_some(0);
            }
            return (self.bindings.symbol(identifier).is_none()
                && matches!(
                    identifier.name.as_str(),
                    "defineComponent" | "_defineComponent" | "defineNuxtComponent" | "createApp"
                ))
            .then_some(0);
        }
        let member = callee.as_member_expression()?;
        match member.static_property_name()? {
            "component" => Some(1),
            "mixin" => Some(0),
            "extend" if self.vue_constructor(member.object()) => Some(0),
            "defineComponent" | "createApp" => self
                .bindings
                .factory_value(&call.callee)
                .is_some_and(|value| {
                    matches!(value, FactoryValue::Export { source, name }
                        if matches!(source,"vue" | "@vue/composition-api")
                            && matches!(name,"defineComponent" | "createApp"))
                })
                .then_some(0),
            _ => None,
        }
    }

    fn vue_constructor(&self, expression: &Expression<'_>) -> bool {
        let Expression::Identifier(identifier) = expression.get_inner_expression() else {
            return false;
        };
        match self.bindings.import(identifier) {
            Some(import) => import.source == "vue" && matches!(import.kind, ImportKind::Default),
            None => identifier.name == "Vue" && self.bindings.symbol(identifier).is_none(),
        }
    }
}
