//! Discover authored native prop bindings and reserved component keys.

use super::{
    DynamicComponentKey, NativePropBinding, NativePropBindings, NativePropTarget,
    binds_dom_property, dom_property_key,
};
use vize_carton::is_native_tag;
use vize_croquis::Croquis;
use vize_relief::{
    DirectiveNode, ElementNode, ExpressionNode, PropNode, RootNode, TemplateChildNode,
};

pub(crate) fn collect_native_prop_bindings(
    summary: &Croquis,
    root: Option<&RootNode<'_>>,
    enabled: bool,
) -> NativePropBindings {
    let mut bindings = NativePropBindings::default();
    let Some(root) = root.filter(|_| enabled) else {
        return bindings;
    };
    let collector = Collector { summary, root };
    for child in &root.children {
        collector.child(child, &mut bindings);
    }
    bindings
}

struct Collector<'s, 'r> {
    summary: &'s Croquis,
    root: &'r RootNode<'r>,
}

impl Collector<'_, '_> {
    fn child(&self, child: &TemplateChildNode<'_>, bindings: &mut NativePropBindings) {
        match child {
            TemplateChildNode::Element(element) => {
                collect_element_bindings(self, element, bindings);
                for child in &element.children {
                    self.child(child, bindings);
                }
            }
            TemplateChildNode::If(node) => {
                for branch in &node.branches {
                    for child in &branch.children {
                        self.child(child, bindings);
                    }
                }
            }
            TemplateChildNode::IfBranch(branch) => {
                for child in &branch.children {
                    self.child(child, bindings);
                }
            }
            TemplateChildNode::For(node) => {
                for child in &node.children {
                    self.child(child, bindings);
                }
            }
            _ => {}
        }
    }

    /// What the reserved `key` of a `<component>` is typed through.
    ///
    /// `vue-tsc` reads the key as a prop of whatever `:is` evaluates to: a
    /// component constructor declares Vue's `key`, while a tag name, a `VNode`
    /// or a union with either accepts any key. Without a dynamic `:is` (a
    /// static `is="div"`, or none at all) it checks nothing. `None` leaves the
    /// key unchecked; a reference names the value the template scope already
    /// binds for this `:is`.
    fn dynamic_component_key(&self, element: &ElementNode<'_>) -> Option<DynamicComponentKey> {
        let start = element.loc.span.start;
        let usage = vize_croquis::facts::component_usage_slice(self.summary)
            .iter()
            .find(|usage| usage.start == start)?;
        if crate::virtual_ts::scope::is_owned_dynamic_component_alias(Some(self.root), usage) {
            return Some(DynamicComponentKey {
                reference: usage.name.clone(),
                authored: false,
            });
        }
        let root = usage.name.split('.').next().unwrap_or_default().trim();
        (crate::virtual_ts::scope::is_owned_named_dynamic_component(Some(self.root), usage)
            && self.summary.bindings.contains(root))
        .then(|| DynamicComponentKey {
            reference: usage.name.trim().into(),
            authored: true,
        })
    }
}

fn collect_element_bindings(
    collector: &Collector<'_, '_>,
    element: &ElementNode<'_>,
    bindings: &mut NativePropBindings,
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
        let dynamic = if element.tag == "component" {
            let Some(key) = collector.dynamic_component_key(element) else {
                return;
            };
            Some(key)
        } else {
            None
        };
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
                            dynamic: dynamic.clone(),
                        },
                        name_start: argument.loc.span.start,
                        name_end: argument.loc.span.end,
                    },
                );
            }
        }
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
