//! Diagnose malformed authored directive values before expression rewriting.
use vize_shared_lib::config::VueVersion;
use vize_shared_lib::expression_guard::scan::is_ecmascript_whitespace;

use super::TransformContext;
use crate::{
    DirectiveNode, ElementNode, ElementType, ExpressionNode, PropNode, SourceLocation,
    errors::ErrorCode,
};

pub(super) fn validate_bind_values(ctx: &mut TransformContext<'_>, el: &ElementNode<'_>) {
    // Vue 1 accepts empty directive getters. This modern missing-binding
    // diagnostic was not part of the older dialects' binding contract.
    if matches!(
        ctx.options.dialect,
        VueVersion::V0_10 | VueVersion::V0_11 | VueVersion::V1
    ) {
        return;
    }
    for prop in &el.props {
        let PropNode::Directive(dir) = prop else {
            continue;
        };
        validate_bind_value(ctx, el, dir);
    }
}

pub(in crate::lane) fn validate_bind_value(
    ctx: &mut TransformContext<'_>,
    el: &ElementNode<'_>,
    dir: &DirectiveNode<'_>,
) {
    if dir.name != "bind" || dir.raw_name.is_none() {
        return;
    }
    // These selectors are consumed by Vue's special outlet and dynamic
    // component transforms rather than the general binding transform.
    if let Some(ExpressionNode::Simple(arg)) = &dir.arg
        && arg.is_static
        && ((el.tag_type == ElementType::Slot && arg.content == "name")
            || (matches!(el.tag, "component" | "Component") && arg.content == "is"))
    {
        return;
    }
    let missing = match &dir.exp {
        None => true,
        Some(ExpressionNode::Simple(exp)) => {
            // JSX can synthesize a static string literal for textContent;
            // an empty literal is a value, unlike a missing expression.
            !exp.is_static && dir.arg.is_some() && exp.content.chars().all(is_ecmascript_whitespace)
        }
        Some(ExpressionNode::Compound(_)) => false,
    };
    if !missing {
        return;
    }
    // Vue 2 selects the input type before trimming the binding value.
    if matches!(ctx.options.dialect, VueVersion::V2 | VueVersion::V2_7)
        && el.tag == "input"
        && let Some(ExpressionNode::Simple(value)) = &dir.exp
        && value
            .loc
            .span
            .slice(ctx.source)
            .chars()
            .all(is_ecmascript_whitespace)
        && el.props.iter().any(|prop| {
            matches!(prop, PropNode::Directive(model)
            if model.name == "model" && model.arg.is_none() && model.modifiers.is_empty()
                && model.exp.as_ref().is_some_and(|exp| matches!(exp,
                    ExpressionNode::Simple(value) if !value.content.is_empty())))
        })
        && let Some(name) = type_binding_name(dir)
    {
        let mut selected = vize_shared_lib::dialect::Vue2ModelType::default();
        for prop in &el.props {
            if let PropNode::Directive(binding) = prop
                && let Some(name) = type_binding_name(binding)
                && let Some(ExpressionNode::Simple(value)) = &binding.exp
            {
                selected.observe(name, value.loc.span.slice(ctx.source));
            }
        }
        if selected.consumes(name) {
            return;
        }
    }
    // Vue 2's special-attribute transforms consume these unmodified
    // names and omit empty values before generic v-bind checking.
    if matches!(ctx.options.dialect, VueVersion::V2 | VueVersion::V2_7)
        && matches!(dir.raw_name, Some(":" | "v-bind" | ":class" | "v-bind:class" | ":style" | "v-bind:style" | ":key" | "v-bind:key" | ":ref" | "v-bind:ref" | ":slot" | "v-bind:slot" | ":is" | "v-bind:is"))
        && dir.modifiers.is_empty()
        && matches!(&dir.arg, Some(ExpressionNode::Simple(arg)) if arg.is_static && matches!(arg.content, "class" | "style" | "key" | "ref" | "slot" | "is"))
        && dir.exp.as_ref().is_some_and(|exp| {
            matches!(exp, ExpressionNode::Simple(value) if value.loc.span.slice(ctx.source).chars().all(is_ecmascript_whitespace))
        })
    {
        return;
    }
    if el.tag_type != ElementType::Template || ctx.options.dialect.uses_vue3_behavior() {
        validate_dynamic_shorthand(ctx, dir);
    }
    // Vue checks shorthand while parsing, but skips the ordinary
    // missing-expression check on structural templates.
    if el.tag_type != ElementType::Template {
        ctx.on_error(ErrorCode::VBindNoExpression, Some(dir.loc.clone()));
    }
}

/// A static no-value argument already acquired its shorthand expression in
/// the parser. A dynamic argument never can.
fn validate_dynamic_shorthand(ctx: &mut TransformContext<'_>, dir: &DirectiveNode<'_>) {
    if dir.name == "bind"
        && dir.raw_name.is_some()
        && dir.exp.is_none()
        && let Some(ExpressionNode::Simple(arg)) = &dir.arg
        && !arg.is_static
    {
        let span = arg.loc.span;
        ctx.on_error_with_message(
            ErrorCode::VBindSameNameShorthand,
            "v-bind with same-name shorthand only allows static argument.",
            Some(SourceLocation::new(
                span.start.saturating_sub(1),
                if ctx.source.as_bytes().get(span.end as usize) == Some(&b']') {
                    span.end.saturating_add(1)
                } else {
                    span.end
                },
            )),
        );
    }
}

fn type_binding_name(dir: &DirectiveNode<'_>) -> Option<&'static str> {
    if dir.name != "bind"
        || !dir.modifiers.is_empty()
        || !matches!(&dir.arg, Some(ExpressionNode::Simple(arg)) if arg.is_static && arg.content == "type")
    {
        return None;
    }
    match dir.raw_name {
        Some(":" | ":type") => Some(":type"),
        Some("v-bind" | "v-bind:type") => Some("v-bind:type"),
        _ => None,
    }
}
