//! `$attrs` passed to Vue's `mergeProps`.
//!
//! `mergeProps` copies every key of every argument into its result, merging
//! `class`, `style` and listeners, so a `v-bind` object it builds from
//! `$attrs` forwards every attribute exactly as `v-bind="$attrs"` does. Only
//! a callee that is Vue's export counts: any other function may drop keys.

use oxc_allocator::Allocator;
use oxc_ast::ast::{Expression, ObjectPropertyKind};
use oxc_parser::Parser;
use oxc_span::SourceType;
use vize_croquis::{Croquis, ScopeData, ScopeKind};
use vize_relief::{ElementNode, PropNode, RootNode, TemplateChildNode};

use super::attrs_expr::expression_source;

/// Whether the `v-bind` object `source` on `element` carries every key of
/// `$attrs` through `mergeProps` calls.
pub(super) fn merges_attrs(
    summary: &Croquis,
    root: &RootNode<'_>,
    element: &ElementNode<'_>,
    source: &str,
) -> bool {
    let allocator = Allocator::default();
    let Ok(expression) = Parser::new(&allocator, source, SourceType::ts()).parse_expression()
    else {
        return false;
    };
    carries_attrs(&expression, &|callee| {
        imports_vue_merge_props(summary, callee)
            && template_scope_binds(
                root.children.as_slice(),
                root.source,
                element.loc.span.start,
                callee,
            ) == Some(false)
    })
}

/// `$attrs`, a `mergeProps` call with an argument that carries it, or an
/// object literal that spreads one. Arguments are read directly, so no
/// function scope inside the expression can rebind the callee.
fn carries_attrs(expression: &Expression<'_>, is_merge_props: &impl Fn(&str) -> bool) -> bool {
    match expression.without_parentheses() {
        Expression::Identifier(identifier) => identifier.name == "$attrs",
        Expression::CallExpression(call) => {
            let Expression::Identifier(callee) = call.callee.without_parentheses() else {
                return false;
            };
            call.arguments.iter().any(|argument| {
                argument
                    .as_expression()
                    .is_some_and(|argument| carries_attrs(argument, is_merge_props))
            }) && is_merge_props(callee.name.as_str())
        }
        Expression::ObjectExpression(object) => object.properties.iter().any(|property| {
            matches!(
                property,
                ObjectPropertyKind::SpreadProperty(spread)
                    if carries_attrs(&spread.argument, is_merge_props)
            )
        }),
        _ => false,
    }
}

/// `local` is a `<script setup>` value import of `mergeProps` from `vue`,
/// under any alias.
fn imports_vue_merge_props(summary: &Croquis, local: &str) -> bool {
    summary.scopes.iter().any(|scope| {
        let ScopeData::ExternalModule(module) = scope.data() else {
            return false;
        };
        !module.is_type_only
            && module.source == "vue"
            && scope
                .parent()
                .and_then(|id| summary.scopes.get_scope(id))
                .is_some_and(|parent| parent.kind == ScopeKind::ScriptSetup)
            && module
                .exports
                .iter()
                .any(|export| export.local_name == local && export.export_name == "mergeProps")
    })
}

/// Whether a `v-for` or `v-slot` around the element starting at `target`
/// may bind `name`, or `None` when no element below `children` starts there.
/// A `v-for` scopes its own element, a `v-slot` only the children. Any
/// mention of the name in such a directive counts. Element spans cover the
/// start tag alone, so the walk finds the target by its start.
fn template_scope_binds(
    children: &[TemplateChildNode<'_>],
    source: &str,
    target: u32,
    name: &str,
) -> Option<bool> {
    children.iter().find_map(|child| match child {
        TemplateChildNode::Element(element) => {
            if element.loc.span.start == target {
                return Some(directive_mentions(element, "for", source, name));
            }
            template_scope_binds(element.children.as_slice(), source, target, name).map(|bound| {
                bound
                    || directive_mentions(element, "for", source, name)
                    || directive_mentions(element, "slot", source, name)
            })
        }
        TemplateChildNode::If(node) => node.branches.iter().find_map(|branch| {
            template_scope_binds(branch.children.as_slice(), source, target, name)
        }),
        _ => None,
    })
}

fn directive_mentions(
    element: &ElementNode<'_>,
    directive: &str,
    source: &str,
    name: &str,
) -> bool {
    element.props.iter().any(|prop| {
        let PropNode::Directive(found) = prop else {
            return false;
        };
        found.name == directive
            && found
                .exp
                .as_ref()
                .is_some_and(|exp| mentions_identifier(expression_source(exp, source), name))
    })
}

fn mentions_identifier(text: &str, name: &str) -> bool {
    let is_part = |character: char| character.is_alphanumeric() || matches!(character, '_' | '$');
    text.match_indices(name).any(|(index, _)| {
        let before = text.get(..index).and_then(|text| text.chars().next_back());
        let after = text
            .get(index + name.len()..)
            .and_then(|text| text.chars().next());
        !before.is_some_and(is_part) && !after.is_some_and(is_part)
    })
}

#[cfg(test)]
mod tests;
