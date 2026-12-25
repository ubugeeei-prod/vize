//! Apply the configurable Vue rule options by replacing the registered rules.

use super::super::config::Linter;
use crate::rules::a11y::HeadingHasContent;
use crate::rules::html::DeprecatedElement;
use crate::rules::opinionated::vue::{NoUnusedScriptVars, PreferConst, VOnHandlerStyle};
use crate::rules::vue::NoRestrictedVBind;
use crate::rules::vue::configured::{
    MaxProps, MaxTemplateDepth, NoRestrictedBlock, NoRestrictedCallAfterAwait, NoRestrictedClass,
    NoRestrictedComponentNames, NoRestrictedComponentOptions, NoRestrictedCustomEvent,
    NoRestrictedHtmlElements, NoRestrictedProps, NoRestrictedStaticAttribute, NoRestrictedVOn,
    NoUnsupportedFeatures,
};
use vize_shared_lib::config::{BooleanDefaultPolicy, ConfiguredVueRuleOptions};

impl Linter {
    /// Configure Boolean defaults without enabling an unselected script rule.
    pub fn with_no_boolean_default(mut self, policy: BooleanDefaultPolicy) -> Self {
        self.script_rule_overrides.insert(
            "script/no-boolean-default",
            Box::new(crate::rules::script::NoBooleanDefault::configured(policy)),
        );
        self
    }
}

pub(super) fn apply(mut linter: Linter, options: &ConfiguredVueRuleOptions) -> Linter {
    if let Some(value) = &options.max_props {
        linter
            .registry
            .replace(Box::new(MaxProps::from_options(value)));
    }
    if let Some(value) = &options.max_template_depth {
        linter
            .registry
            .replace(Box::new(MaxTemplateDepth::from_options(value)));
    }
    if let Some(value) = &options.no_restricted_block {
        linter
            .registry
            .replace(Box::new(NoRestrictedBlock::from_options(value)));
    }
    if let Some(value) = &options.no_restricted_call_after_await {
        linter
            .registry
            .replace(Box::new(NoRestrictedCallAfterAwait::from_options(value)));
    }
    if let Some(value) = &options.no_restricted_class {
        linter
            .registry
            .replace(Box::new(NoRestrictedClass::from_options(value)));
    }
    if let Some(value) = &options.no_restricted_component_names {
        linter
            .registry
            .replace(Box::new(NoRestrictedComponentNames::from_options(value)));
    }
    if let Some(value) = &options.no_restricted_component_options {
        linter
            .registry
            .replace(Box::new(NoRestrictedComponentOptions::from_options(value)));
    }
    if let Some(value) = &options.no_restricted_custom_event {
        linter
            .registry
            .replace(Box::new(NoRestrictedCustomEvent::from_options(value)));
    }
    if let Some(value) = &options.no_restricted_html_elements {
        linter
            .registry
            .replace(Box::new(NoRestrictedHtmlElements::from_options(value)));
    }
    if let Some(value) = &options.no_restricted_props {
        linter
            .registry
            .replace(Box::new(NoRestrictedProps::from_options(value)));
    }
    if let Some(value) = &options.no_restricted_static_attribute {
        linter
            .registry
            .replace(Box::new(NoRestrictedStaticAttribute::from_options(value)));
    }
    if let Some(value) = &options.deprecated_element
        && linter.registry.has_rule("html/deprecated-element")
    {
        linter
            .registry
            .replace(Box::new(DeprecatedElement::from_options(value)));
    }
    if let Some(value) = &options.no_restricted_v_bind
        && linter.registry.has_rule("vue/no-restricted-v-bind")
    {
        linter
            .registry
            .replace(Box::new(NoRestrictedVBind::from_options(value)));
    }
    if let Some(value) = &options.no_restricted_v_on {
        linter
            .registry
            .replace(Box::new(NoRestrictedVOn::from_options(value)));
    }
    if let Some(value) = &options.no_unsupported_features {
        linter
            .registry
            .replace(Box::new(NoUnsupportedFeatures::from_options(value)));
    }
    if let Some(value) = &options.no_unused_script_vars {
        linter
            .registry
            .replace(Box::new(NoUnusedScriptVars::from_options(value)));
    }
    if let Some(value) = &options.prefer_const {
        linter
            .registry
            .replace(Box::new(PreferConst::from_options(value)));
    }
    if let Some(value) = options.v_on_handler_style
        && linter.registry.has_rule("vue/v-on-handler-style")
    {
        linter
            .registry
            .replace(Box::new(VOnHandlerStyle::from_options(value)));
    }
    if let Some(value) = &options.heading_has_content
        && linter.registry.has_rule("a11y/heading-has-content")
    {
        linter
            .registry
            .replace(Box::new(HeadingHasContent::from_options(value)));
    }
    if let Some(value) = &options.consistent_type_imports {
        linter.script_rule_overrides.insert(
            "script/consistent-type-imports",
            Box::new(crate::rules::script::ConsistentTypeImports::from_options(
                value,
            )),
        );
    }
    linter
}
