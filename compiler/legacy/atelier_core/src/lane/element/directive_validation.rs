//! Diagnose malformed authored directive values before expression rewriting.
use vize_shared_lib::config::VueVersion;
use vize_shared_lib::expression_guard::scan::is_ecmascript_whitespace;

use super::TransformContext;
use crate::{
    DirectiveNode, ElementNode, ElementType, ExpressionNode, PropNode, SourceLocation,
    errors::ErrorCode,
};

pub(super) fn validate_directive_values(ctx: &mut TransformContext<'_>, el: &ElementNode<'_>) {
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
        match dir.name {
            "bind" => validate_bind_value(ctx, el, dir),
            "on" | "show"
                if dir.raw_name.is_some()
                    && dir.exp.is_none()
                    && el.tag_type != ElementType::Template
                    && ctx.options.dialect.uses_vue3_behavior() =>
            {
                // SSR skips DOM listeners and handles built-ins without the
                // ordinary component props transform. Slots still pass props.
                if ctx.options.ssr && crate::codegen::is_builtin_component(el.tag).is_some() {
                    continue;
                }
                let code = if dir.name == "show" {
                    ErrorCode::VShowNoExpression
                } else if (dir.arg.is_none() || dir.modifiers.is_empty())
                    && (!ctx.options.ssr
                        || matches!(el.tag_type, ElementType::Component | ElementType::Slot))
                {
                    ErrorCode::VOnNoExpression
                } else {
                    continue;
                };
                ctx.on_error(code, Some(dir.loc.clone()));
            }
            _ => {}
        }
    }
}

pub(in crate::lane) fn validate_bind_value(
    ctx: &mut TransformContext<'_>,
    el: &ElementNode<'_>,
    dir: &DirectiveNode<'_>,
) {
    // Early dialects accept empty getters, including consumed branch keys.
    if matches!(
        ctx.options.dialect,
        VueVersion::V0_10 | VueVersion::V0_11 | VueVersion::V1
    ) || dir.name != "bind"
        || dir.raw_name.is_none()
    {
        return;
    }
    // These selectors are consumed by Vue's special outlet and dynamic
    // component transforms rather than the general binding transform.
    let vue2 = matches!(ctx.options.dialect, VueVersion::V2 | VueVersion::V2_7);
    if (!vue2 || dir.modifiers.is_empty())
        && let Some(ExpressionNode::Simple(arg)) = &dir.arg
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
    if vue2 && vue2_consumes_input_type(ctx, el, dir) {
        return;
    }
    // Vue 2's special-attribute transforms consume these unmodified
    // names and omit empty values before generic v-bind checking.
    if vue2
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

/// Vue 2's input model pre-transform calls getBindingAttr only if either
/// spelling is nonempty. It removes the short spelling first and only
/// removes the long spelling if the short value was absent or empty.
fn vue2_consumes_input_type(
    ctx: &TransformContext<'_>,
    el: &ElementNode<'_>,
    dir: &DirectiveNode<'_>,
) -> bool {
    if el.tag != "input" {
        return false;
    }
    let Some(alias) = vue2_type_alias(dir) else {
        return false;
    };
    let mut first = [None, None];
    let mut nonempty = [false, false];
    let mut model = false;
    for prop in &el.props {
        let PropNode::Directive(prop) = prop else {
            continue;
        };
        if prop.name == "model" && prop.arg.is_none() && prop.modifiers.is_empty() {
            model = authored_nonempty(ctx, prop);
        }
        if let Some((first, nonempty)) = vue2_type_alias(prop)
            .and_then(|alias| first.get_mut(alias).zip(nonempty.get_mut(alias)))
        {
            first.get_or_insert(prop.loc.span.start);
            *nonempty = authored_nonempty(ctx, prop);
        }
    }
    let [short_nonempty, long_nonempty] = nonempty;
    model
        && (short_nonempty || long_nonempty)
        && (alias == 0 || !short_nonempty)
        && first.get(alias).copied().flatten() == Some(dir.loc.span.start)
}

fn vue2_type_alias(dir: &DirectiveNode<'_>) -> Option<usize> {
    if dir.name != "bind"
        || !dir.modifiers.is_empty()
        || !matches!(&dir.arg, Some(ExpressionNode::Simple(arg)) if arg.is_static && arg.content == "type")
    {
        return None;
    }
    match dir.raw_name {
        Some(":" | ":type") => Some(0),
        Some("v-bind" | "v-bind:type") => Some(1),
        _ => None,
    }
}

fn authored_nonempty(ctx: &TransformContext<'_>, dir: &DirectiveNode<'_>) -> bool {
    !dir.shorthand
        && matches!(&dir.exp, Some(ExpressionNode::Simple(value))
        if !value.loc.span.slice(ctx.source).is_empty())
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
