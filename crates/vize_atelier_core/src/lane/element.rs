//! Element transformation functions.

use vize_l0::{Box, capitalize, is_builtin_directive, is_platform_tag};

use crate::codegen::is_dynamic_component;
use crate::steps::v_slot::validate_v_slot_usage;
use crate::{ElementNode, ElementType, ExpressionNode, InterpolationNode, PropNode, RuntimeHelper};

use super::{ExitFns, TransformContext};

mod custom_directive;
mod directive_expressions;
mod frozen;
mod model_directives;
mod vapor_runtime_props;
mod vapor_static_style;
mod vue_is;
use directive_expressions::process_directive_expressions;
/// Transform element node
pub fn transform_element<'a>(
    ctx: &mut TransformContext<'a>,
    el: &mut Box<'a, ElementNode<'a>>,
) -> Option<ExitFns<'a>> {
    frozen::resolve_identity(ctx, el);
    validate_v_slot_usage(ctx, el);
    // Process props and directives
    process_element_props(ctx, el);

    // Determine helpers based on element type
    match el.tag_type {
        ElementType::Element => {
            ctx.helper(RuntimeHelper::CreateElementVNode);
        }
        ElementType::Component => {
            if is_dynamic_component(el, ctx.source) {
                return None;
            }

            // Only add ResolveComponent if component is not in binding metadata
            let is_in_bindings = ctx
                .options
                .binding_metadata
                .as_ref()
                .map(|m| m.bindings.contains_key(el.tag))
                .unwrap_or(false);
            if !is_in_bindings {
                ctx.helper(RuntimeHelper::ResolveComponent);
            }
            // Defer add_component to exit phase so inner components resolve before outer ones
            let tag = el.tag;
            let mut exits = ExitFns::new();
            exits.push(std::boxed::Box::new(move |ctx| {
                ctx.add_component(tag);
            }));
            return Some(exits);
        }
        ElementType::Slot => {
            ctx.helper(RuntimeHelper::RenderSlot);
        }
        ElementType::Template => {
            ctx.helper(RuntimeHelper::Fragment);
        }
    }

    None
}

fn maybe_promote_element_to_component(
    ctx: &TransformContext<'_>,
    el: &mut Box<'_, ElementNode<'_>>,
) {
    if el.tag_type != ElementType::Element || ctx.is_jsx_custom_element(el) {
        return;
    }

    if is_platform_tag(el.tag) {
        return;
    }

    if is_registered_component(ctx, el.tag) {
        el.tag_type = ElementType::Component;
        return;
    }

    if ctx.custom_elements.matches(el.tag) {
        return;
    }

    if el.tag == "component"
        || el.tag.chars().next().is_some_and(|c| c.is_uppercase())
        || el.tag.contains('-')
        || has_is_attribute(el)
    {
        el.tag_type = ElementType::Component;
    }
}

fn has_is_attribute(el: &ElementNode<'_>) -> bool {
    el.props.iter().any(|prop| match prop {
        PropNode::Directive(dir) => {
            dir.name == "is"
                || (dir.name == "bind"
                    && matches!(
                        &dir.arg,
                        Some(ExpressionNode::Simple(arg)) if arg.content == "is"
                    ))
        }
        PropNode::Attribute(attr) => attr.name == "is",
    })
}

fn is_registered_component(ctx: &TransformContext<'_>, tag: &str) -> bool {
    if ctx.is_component_registered(tag) {
        return true;
    }

    if tag.contains('-') || tag.contains('_') {
        let camel = vize_l0::camelize(tag);
        if ctx.is_component_registered(camel.as_str()) {
            return true;
        }

        let pascal = capitalize(&camel);
        return ctx.is_component_registered(pascal.as_str());
    }

    let pascal = capitalize(tag);
    ctx.is_component_registered(pascal.as_str())
}

/// Process element properties and directives
// One call per element. Kept out of line so `transform_element` does not
// absorb it, which the optimizer otherwise decides differently per build.
#[inline(never)]
fn process_element_props<'a>(ctx: &mut TransformContext<'a>, el: &mut Box<'a, ElementNode<'a>>) {
    let runtime_only =
        (ctx.options.vapor && !ctx.options.ssr && el.tag_type == ElementType::Element)
            .then(|| vapor_runtime_props::RuntimeOnlyContext::new(el));
    if el.props.is_empty()
        || (runtime_only.is_none()
            && !el
                .props
                .iter()
                .any(|prop| matches!(prop, PropNode::Directive(_))))
    {
        return;
    }

    let is_component = el.tag_type == ElementType::Component;

    // Vue 2 v-on event-modifier sugar (`@click.native`, numeric keycodes such
    // as `@keyup.13`). Legacy-only and dialect-gated: a no-op for the default
    // Vue 3 dialect (and every other legacy line), so the directive modifiers
    // stay byte-identical there. Runs before any modifier classification so
    // `.native` is stripped and numeric keycodes are rewritten to key names.
    #[cfg(feature = "legacy")]
    if ctx.supports_v2_event_sugar() {
        for prop in el.props.iter_mut() {
            if let PropNode::Directive(dir) = prop
                && dir.name == "on"
            {
                crate::steps::legacy::desugar_v2_v_on_modifiers(dir);
            }
        }
    }

    // Process directive expressions with _ctx prefix if needed. That pass
    // drops the retained AST, so it folds literal styles itself; otherwise
    // the loop below finds the candidate.
    let prefixed = ctx.options.prefix_identifiers || ctx.options.is_ts;
    if prefixed {
        process_directive_expressions(ctx, el, runtime_only.is_some());
    }
    let fold_style = runtime_only.is_some() && !prefixed;
    let mut style = None;

    // Collect indices of v-model directives to process (skip in vapor mode)
    let mut model_indices: std::vec::Vec<usize> = std::vec::Vec::new();
    for (i, prop) in el.props.iter_mut().enumerate() {
        if let PropNode::Attribute(attr) = prop {
            if let Some(runtime_only) = runtime_only
                && runtime_only.matches(attr.name)
            {
                *prop = vapor_runtime_props::RuntimeOnlyContext::directive(ctx, attr);
            }
            // A converted attribute is always a built-in `v-bind`: unlike an
            // authored directive it cannot register helpers or v-model work.
            continue;
        }
        if let PropNode::Directive(dir) = prop {
            match dir.name {
                "model" if !ctx.options.vapor => {
                    model_indices.push(i);
                }
                "bind" => {
                    if fold_style
                        && style.is_none()
                        && let Some(css) = vapor_static_style::literal_css(dir)
                    {
                        style = Some((i, css));
                    }
                }
                // Built-ins skip the directive-set lookup below.
                "on" => {}
                "slot" => {
                    ctx.helper(RuntimeHelper::RenderSlot);
                }
                // v-show is a built-in directive - it uses vShow helper directly
                // No need to add to ctx.directives (which would use resolveDirective)
                "show" => {}
                // Handle custom directives - register them for resolveDirective
                _ if !is_builtin_directive(dir.name) => custom_directive::register(ctx, dir),
                _ => {}
            }
        }
    }
    if let Some((index, css)) = style {
        vapor_static_style::fold_at(ctx, el, index, &css);
    }

    if !model_indices.is_empty() {
        model_directives::apply(ctx, el, &model_indices, is_component);
    }
}

/// Transform interpolation node
pub fn transform_interpolation<'a>(
    ctx: &mut TransformContext<'a>,
    interp: &mut Box<'a, InterpolationNode<'a>>,
) {
    ctx.helper(RuntimeHelper::ToDisplayString);

    // Process the expression to add _ctx. prefix and/or strip TypeScript if needed
    if ctx.options.prefix_identifiers || ctx.options.is_ts {
        use crate::steps::expression::process_expression;
        let processed = process_expression(ctx, &interp.content, false);
        interp.content = processed;
    }
}

#[cfg(test)]
mod tests;
