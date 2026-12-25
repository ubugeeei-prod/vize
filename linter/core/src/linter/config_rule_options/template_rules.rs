//! Apply eslint-plugin-vue template rule options by replacing registered rules.
//!
//! Options never enable a rule: a rule the preset did not register stays absent.

use super::super::config::Linter;
use crate::rules::vue::{
    AttributeGroup, ConfiguredAttributeOrder, ConfiguredNoChildContent, ConfiguredNoUnusedVars,
    ConfiguredRequireToggleInsideTransition, NoDuplicateAttributes, NoLoneTemplate,
    NoMultipleTemplateRoot, NoStaticInlineStyles, NoUnusedComponents, NoUnusedVars, NoVHtml,
};
use vize_linter_rule::rule::Rule;
use vize_shared_lib::config::{AttributeOrderGroup, TemplateRuleOptions};

pub(super) fn apply(mut linter: Linter, options: &TemplateRuleOptions) -> Linter {
    if let Some(value) = &options.attribute_order {
        let order = value.order.as_ref().map(|order| {
            order
                .iter()
                .map(|entry| entry.groups().iter().flat_map(|group| groups(*group)))
        });
        replace(
            &mut linter,
            ConfiguredAttributeOrder::new(
                order,
                value.alphabetical,
                value.sort_line_length,
                value.ignore_v_bind_object,
            ),
        );
    }
    if let Some(value) = &options.no_child_content {
        let directives = value.additional_directives.iter().map(|name| name.as_str());
        replace(&mut linter, ConfiguredNoChildContent::new(directives));
    }
    if let Some(value) = &options.require_toggle_inside_transition {
        let directives = value.additional_directives.iter().map(|name| name.as_str());
        replace(
            &mut linter,
            ConfiguredRequireToggleInsideTransition::new(directives),
        );
    }
    if let Some(value) = options.no_duplicate_attributes {
        replace(
            &mut linter,
            NoDuplicateAttributes {
                allow_coexist_class: value.allow_coexist_class.unwrap_or(true),
                allow_coexist_style: value.allow_coexist_style.unwrap_or(true),
            },
        );
    }
    if let Some(value) = options.no_multiple_template_root {
        replace(
            &mut linter,
            NoMultipleTemplateRoot {
                disallow_comments: value.disallow_comments,
            },
        );
    }
    if let Some(value) = options.no_lone_template {
        replace(
            &mut linter,
            NoLoneTemplate {
                ignore_accessible: value.ignore_accessible,
            },
        );
    }
    if let Some(value) = options.no_static_inline_styles {
        replace(
            &mut linter,
            NoStaticInlineStyles {
                allow_binding: value.allow_binding,
            },
        );
    }
    if let Some(value) = options.no_unused_components {
        replace(
            &mut linter,
            NoUnusedComponents {
                report_with_dynamic_is: !value.ignore_when_binding_present.unwrap_or(true),
                ..NoUnusedComponents::default()
            },
        );
    }
    if let Some(value) = &options.no_unused_vars {
        match value
            .ignore_pattern
            .as_deref()
            .filter(|pattern| !pattern.is_empty())
            .and_then(ConfiguredNoUnusedVars::new)
        {
            Some(rule) => replace(&mut linter, rule),
            None => replace(&mut linter, NoUnusedVars::default()),
        }
    }
    if let Some(value) = &options.no_v_html {
        let rule = match value.ignore_pattern.as_deref() {
            Some(pattern) if !pattern.is_empty() => NoVHtml::with_ignore_pattern(pattern),
            _ => NoVHtml::default(),
        };
        replace(&mut linter, rule);
    }
    linter
}

/// The rule groups one configured name stands for.
fn groups(group: AttributeOrderGroup) -> &'static [AttributeGroup] {
    match group {
        AttributeOrderGroup::Definition => &[AttributeGroup::Definition],
        AttributeOrderGroup::ListRendering => &[AttributeGroup::ListRendering],
        AttributeOrderGroup::Conditionals => &[AttributeGroup::Conditionals],
        AttributeOrderGroup::RenderModifiers => &[AttributeGroup::RenderModifiers],
        AttributeOrderGroup::Global => &[AttributeGroup::Global],
        AttributeOrderGroup::Unique => &[AttributeGroup::Unique],
        AttributeOrderGroup::Slot => &[AttributeGroup::Slot],
        AttributeOrderGroup::TwoWayBinding => &[AttributeGroup::TwoWayBinding],
        AttributeOrderGroup::OtherDirectives => &[AttributeGroup::OtherDirectives],
        AttributeOrderGroup::OtherAttr => &[
            AttributeGroup::AttrDynamic,
            AttributeGroup::AttrStatic,
            AttributeGroup::AttrShorthandBool,
        ],
        AttributeOrderGroup::AttrDynamic => &[AttributeGroup::AttrDynamic],
        AttributeOrderGroup::AttrStatic => &[AttributeGroup::AttrStatic],
        AttributeOrderGroup::AttrShorthandBool => &[AttributeGroup::AttrShorthandBool],
        AttributeOrderGroup::Events => &[AttributeGroup::Events],
        AttributeOrderGroup::Content => &[AttributeGroup::Content],
    }
}

fn replace(linter: &mut Linter, rule: impl Rule + 'static) {
    if linter.registry.has_rule(rule.meta().name) {
        linter.registry.replace(Box::new(rule));
    }
}

#[cfg(test)]
mod tests;
