//! Discover authored native prop bindings and reserved component keys.

use super::{
    NativePropBinding, NativePropBindings, NativePropTarget, binds_dom_property, dom_property_key,
};
use std::cell::OnceCell;
use vize_carton::{FxHashMap, is_native_tag};
use vize_relief::{
    DirectiveNode, ElementNode, ExpressionNode, PropNode, RootNode, TemplateChildNode,
};

pub(crate) fn collect_native_prop_bindings(
    root: Option<&RootNode<'_>>,
    summary: &vize_croquis::Croquis,
    enabled: bool,
) -> (NativePropBindings, bool) {
    let mut bindings = NativePropBindings::default();
    let Some(root) = root.filter(|_| enabled) else {
        return (bindings, false);
    };
    let targets = ComponentTargets {
        summary,
        usages: vize_croquis::facts::component_usage_slice(summary),
        by_start: OnceCell::new(),
        vnode_type: OnceCell::new(),
    };
    for child in &root.children {
        collect_child_bindings(child, &mut bindings, &targets);
    }
    // A VNode alias is prepared only when a dynamic key context is built.
    // Keep the final-row check when that happened: a later binding can replace
    // the same authored range, including with an ordinary component key.
    let needs_key_vnode_import = targets.vnode_type.get().is_some()
        && bindings
            .values()
            .any(|binding| binding.dynamic_key_target().is_some());
    (bindings, needs_key_vnode_import)
}

#[cfg(test)]
mod tests;

fn collect_child_bindings(
    child: &TemplateChildNode<'_>,
    bindings: &mut NativePropBindings,
    targets: &ComponentTargets<'_>,
) {
    match child {
        TemplateChildNode::Element(element) => collect_element_bindings(element, bindings, targets),
        TemplateChildNode::If(node) => {
            for branch in &node.branches {
                for child in &branch.children {
                    collect_child_bindings(child, bindings, targets);
                }
            }
        }
        TemplateChildNode::IfBranch(branch) => {
            for child in &branch.children {
                collect_child_bindings(child, bindings, targets);
            }
        }
        TemplateChildNode::For(node) => {
            for child in &node.children {
                collect_child_bindings(child, bindings, targets);
            }
        }
        _ => {}
    }
}

fn collect_element_bindings(
    element: &ElementNode<'_>,
    bindings: &mut NativePropBindings,
    targets: &ComponentTargets<'_>,
) {
    if is_native_tag(element.tag) {
        let renders_as_fragment = renders_as_fragment(element);
        for (index, prop) in element.props.iter().enumerate() {
            let PropNode::Directive(directive) = prop else {
                continue;
            };
            if let Some((range, mut binding)) = native_prop_binding(element, directive) {
                if renders_as_fragment
                    && !matches!(&binding.target, NativePropTarget::Property { name, .. } if name == "key")
                {
                    continue;
                }
                if overridden_by_later_attribute(&binding.target, element.props.get(index + 1..)) {
                    continue;
                }
                if let NativePropTarget::Spread {
                    overridden,
                    any_key_overridden,
                    ..
                } = &mut binding.target
                {
                    for later in element.props.iter().skip(index + 1) {
                        match later {
                            PropNode::Attribute(attribute) => {
                                overridden.push(attribute.name.into())
                            }
                            // `vue-tsc` writes a `.prop` binding into the same
                            // literal, so it overrides the spread's key too.
                            PropNode::Directive(directive) if directive.name == "bind" => {
                                match &directive.arg {
                                    Some(ExpressionNode::Simple(argument))
                                        if argument.is_static =>
                                    {
                                        overridden.push(argument.content.into());
                                        if binds_dom_property(directive) {
                                            overridden.push(dom_property_key(
                                                directive,
                                                argument.content,
                                            ));
                                        }
                                    }
                                    Some(_) => *any_key_overridden = true,
                                    None => {}
                                }
                            }
                            _ => {}
                        }
                    }
                }
                bindings.insert(range, binding);
            }
        }
    } else {
        for prop in &element.props {
            let PropNode::Directive(directive) = prop else {
                continue;
            };
            if directive.name == "bind"
                && let Some(ExpressionNode::Simple(argument)) = &directive.arg
                && argument.is_static
                && argument.content == "key"
                && let Some(expression) = &directive.exp
            {
                let location = expression.loc();
                bindings.insert(
                    (location.span.start, location.span.end),
                    NativePropBinding {
                        target: NativePropTarget::ComponentKey {
                            dynamic_target: (element.tag == "component"
                                && element.props.iter().any(|prop| {
                                    matches!(prop, PropNode::Directive(directive)
                                        if directive.name == "bind"
                                            && matches!(&directive.arg,
                                                Some(ExpressionNode::Simple(argument))
                                                    if argument.is_static && argument.content == "is"))
                                }))
                                .then(|| targets.name(element.loc.span.start))
                                .flatten()
                                .map(|target| (target.into(), targets.vnode_type.get_or_init(|| super::component_keys::vnode_type_name(targets.summary)).clone())),
                        },
                        name_start: argument.loc.span.start,
                        name_end: argument.loc.span.end,
                    },
                );
            }
        }
    }
    for child in &element.children {
        collect_child_bindings(child, bindings, targets);
    }
}

/// Index only a file that actually binds a dynamic component key. Repeated
/// keys must not rescan every component usage and introduce quadratic work.
struct ComponentTargets<'a> {
    summary: &'a vize_croquis::Croquis,
    vnode_type: OnceCell<vize_carton::String>,
    usages: &'a [vize_croquis::analysis::ComponentUsage],
    by_start: OnceCell<FxHashMap<u32, &'a str>>,
}

impl ComponentTargets<'_> {
    fn name(&self, start: u32) -> Option<&str> {
        self.by_start
            .get_or_init(|| {
                self.usages
                    .iter()
                    .map(|usage| (usage.start, usage.name.as_str()))
                    .collect()
            })
            .get(&start)
            .copied()
    }
}

/// `vue-tsc` writes element props into one object literal in authored order,
/// so a plain `class` / `style` after `:class` / `:style` is the value
/// it checks (`<div :class="flag" class="row">` is clean). Other names
/// cannot repeat on an element.
fn overridden_by_later_attribute(
    target: &NativePropTarget,
    later: Option<&[PropNode<'_>]>,
) -> bool {
    let NativePropTarget::Property { name, .. } = target else {
        return false;
    };
    matches!(name.as_str(), "class" | "style")
        && later.unwrap_or_default().iter().any(
            |prop| matches!(prop, PropNode::Attribute(attribute) if attribute.name == name.as_str()),
        )
}

/// Whether this `<template>` stands for a fragment or a slot body rather than
/// for the DOM element of the same name.
///
/// A fragment-hosting `<template>` does not apply the HTML `<template>`
/// element's attributes, so bindings such as `:id` stay ordinary unchecked
/// expressions there. Vue's reserved `key` prop is different: recent
/// `vue-tsc` still checks it against `PropertyKey | undefined`, including the
/// nullable key shape Voicevox's `ToolBar.vue` exposes.
///
/// A bare `<template :id="1">` still renders the element and keeps its normal
/// element-prop check.
fn renders_as_fragment(element: &ElementNode<'_>) -> bool {
    element.tag == "template"
        && element.props.iter().any(|prop| match prop {
            PropNode::Directive(directive) => {
                matches!(directive.name, "for" | "if" | "else-if" | "else" | "slot")
            }
            PropNode::Attribute(_) => false,
        })
}

/// Every statically named `v-bind` on a native element is a checkable binding.
///
/// `vue-tsc` checks each one against the element's own prop type — `<a
/// :href="1">` is `TS2322` exactly like `<button :disabled="'yes'">` — so the
/// name is not filtered. An attribute the element type does not declare
/// (`:data-id`, `:aria-label`, a custom attribute) resolves through
/// `$NativeElementProp` to `unknown`, which accepts any value, so the
/// unchecked attributes stay unchecked without a name list to maintain.
///
/// A dynamic name (`:[key]="x"`) has no statically known prop to check against
/// and is skipped. Argument-less bindings check the spread operand instead.
fn native_prop_binding(
    element: &ElementNode<'_>,
    directive: &DirectiveNode<'_>,
) -> Option<((u32, u32), NativePropBinding)> {
    if directive.name != "bind" {
        return None;
    }
    let expression = directive.exp.as_ref()?;
    let expression_location = expression.loc();
    if directive.arg.is_none() {
        return Some((
            (expression_location.span.start, expression_location.span.end),
            NativePropBinding {
                target: NativePropTarget::Spread {
                    tag: element.tag.into(),
                    overridden: Vec::new(),
                    any_key_overridden: false,
                },
                name_start: expression_location.span.start,
                name_end: expression_location.span.end,
            },
        ));
    }
    let ExpressionNode::Simple(argument) = directive.arg.as_ref()? else {
        return None;
    };
    if !argument.is_static {
        return None;
    }
    let target = if binds_dom_property(directive) {
        NativePropTarget::DomProperty {
            tag: element.tag.into(),
            namespace: element.ns,
            name: dom_property_key(directive, argument.content),
        }
    } else {
        NativePropTarget::Property {
            tag: element.tag.into(),
            name: argument.content.into(),
        }
    };
    Some((
        (expression_location.span.start, expression_location.span.end),
        NativePropBinding {
            target,
            name_start: argument.loc.span.start,
            name_end: argument.loc.span.end,
        },
    ))
}
