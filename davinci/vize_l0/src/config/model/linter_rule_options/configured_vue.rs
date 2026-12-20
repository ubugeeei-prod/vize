//! Options for the configurable eslint-plugin-vue rules.
//!
//! Each rule checks nothing until its option is present. A missing limit, or a
//! limit of zero, means unlimited.

use serde::{Deserialize, Serialize};

pub use super::consistent_type_imports::{
    ConsistentTypeImportsOptions, TypeImportFixStyle, TypeImportPreference,
};
use super::real_project_allowances::HeadingHasContentOptions;
use super::script_unused::{NoUnusedScriptVarsOptions, PreferConstOptions};
use super::v_on_handler_style::VOnHandlerStyleConfig;
use crate::String;

mod restricted_bind;
pub use restricted_bind::{RestrictedVBind, RestrictedVBindEntry, RestrictedVBindSpec};
mod restricted_entries;
mod restricted_static;
pub use restricted_static::{
    RestrictedStaticAttribute, RestrictedStaticAttributeSpec, RestrictedStaticAttributes,
    RestrictedStaticValue,
};

pub use restricted_entries::{
    RestrictedHtmlElement, RestrictedHtmlElementSpec, RestrictedHtmlElements, RestrictedVOn,
    RestrictedVOnEntry, RestrictedVOnSpec,
};

/// `vue/max-props`. Absent or zero means unlimited.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct MaxPropsOptions {
    /// Maximum number of props. `None` or `0` checks nothing.
    pub max_props: Option<u32>,
}

/// `vue/max-template-depth`. Absent or zero means unlimited.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct MaxTemplateDepthOptions {
    /// Maximum element nesting. `None` or `0` checks nothing.
    pub max_depth: Option<u32>,
}

/// A string or a list of strings.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum RestrictedNames {
    /// One name.
    One(String),
    /// Several names.
    Many(Vec<String>),
}

impl RestrictedNames {
    /// Names the rule compares.
    pub fn names(&self) -> Vec<String> {
        match self {
            Self::One(name) => vec![name.clone()],
            Self::Many(names) => names.clone(),
        }
    }
}

/// One restricted call: an import from `module` reached through `path`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct CallAfterAwaitSpec {
    /// Module specifier, for example `vue`.
    pub module: String,
    /// Import path. A missing path means `default`.
    #[serde(default)]
    pub path: Option<RestrictedNames>,
    /// Message that replaces the default.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

impl CallAfterAwaitSpec {
    /// Path segments. A missing path is `default`.
    pub fn segments(&self) -> Vec<String> {
        match &self.path {
            Some(names) => {
                let names = names.names();
                if names.is_empty() {
                    vec!["default".into()]
                } else {
                    names
                }
            }
            None => vec!["default".into()],
        }
    }
}

/// One spec or a list of specs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum CallAfterAwaitOptions {
    /// A single restriction.
    One(CallAfterAwaitSpec),
    /// Several restrictions.
    Many(Vec<CallAfterAwaitSpec>),
}

impl CallAfterAwaitOptions {
    /// Every configured restriction.
    pub fn restrictions(&self) -> Vec<CallAfterAwaitSpec> {
        match self {
            Self::One(spec) => vec![spec.clone()],
            Self::Many(specs) => specs.clone(),
        }
    }
}

/// `vue/no-unsupported-features`. An empty version checks nothing.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct UnsupportedFeaturesOptions {
    /// Vue version range. Empty checks nothing.
    pub version: Option<String>,
    /// Feature ids to skip, such as `define-model`.
    pub ignores: Option<Vec<String>>,
}

/// Deprecated HTML tags the project still permits.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct DeprecatedElementOptions {
    /// Literal names and regular expressions.
    pub ignores: Vec<String>,
}

/// Flattened options for configurable template and script rules.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct ConfiguredVueRuleOptions {
    /// `vue/max-props`.
    #[serde(rename = "vue/max-props", skip_serializing_if = "Option::is_none")]
    pub max_props: Option<MaxPropsOptions>,
    /// `vue/max-template-depth`.
    #[serde(
        rename = "vue/max-template-depth",
        skip_serializing_if = "Option::is_none"
    )]
    pub max_template_depth: Option<MaxTemplateDepthOptions>,
    /// `vue/no-restricted-block`.
    #[serde(
        rename = "vue/no-restricted-block",
        skip_serializing_if = "Option::is_none"
    )]
    pub no_restricted_block: Option<RestrictedNames>,
    /// `vue/no-restricted-call-after-await`.
    #[serde(
        rename = "vue/no-restricted-call-after-await",
        skip_serializing_if = "Option::is_none"
    )]
    pub no_restricted_call_after_await: Option<CallAfterAwaitOptions>,
    /// `vue/no-restricted-class`.
    #[serde(
        rename = "vue/no-restricted-class",
        skip_serializing_if = "Option::is_none"
    )]
    pub no_restricted_class: Option<RestrictedNames>,
    /// `vue/no-restricted-component-names`.
    #[serde(
        rename = "vue/no-restricted-component-names",
        skip_serializing_if = "Option::is_none"
    )]
    pub no_restricted_component_names: Option<RestrictedNames>,
    /// `vue/no-restricted-component-options`.
    #[serde(
        rename = "vue/no-restricted-component-options",
        skip_serializing_if = "Option::is_none"
    )]
    pub no_restricted_component_options: Option<RestrictedNames>,
    /// `vue/no-restricted-custom-event`.
    #[serde(
        rename = "vue/no-restricted-custom-event",
        skip_serializing_if = "Option::is_none"
    )]
    pub no_restricted_custom_event: Option<RestrictedNames>,
    /// `vue/no-restricted-html-elements`.
    #[serde(
        rename = "vue/no-restricted-html-elements",
        skip_serializing_if = "Option::is_none"
    )]
    pub no_restricted_html_elements: Option<RestrictedHtmlElements>,
    /// `vue/no-restricted-props`.
    #[serde(
        rename = "vue/no-restricted-props",
        skip_serializing_if = "Option::is_none"
    )]
    pub no_restricted_props: Option<RestrictedNames>,
    /// `vue/no-restricted-static-attribute`.
    #[serde(
        rename = "vue/no-restricted-static-attribute",
        skip_serializing_if = "Option::is_none"
    )]
    pub no_restricted_static_attribute: Option<RestrictedStaticAttributes>,
    /// `html/deprecated-element`.
    #[serde(
        rename = "html/deprecated-element",
        skip_serializing_if = "Option::is_none"
    )]
    pub deprecated_element: Option<DeprecatedElementOptions>,
    /// `vue/no-restricted-v-bind`.
    #[serde(
        rename = "vue/no-restricted-v-bind",
        skip_serializing_if = "Option::is_none"
    )]
    pub no_restricted_v_bind: Option<RestrictedVBind>,
    /// `vue/no-restricted-v-on`.
    #[serde(
        rename = "vue/no-restricted-v-on",
        skip_serializing_if = "Option::is_none"
    )]
    pub no_restricted_v_on: Option<RestrictedVOn>,
    /// `vue/no-unsupported-features`.
    #[serde(
        rename = "vue/no-unsupported-features",
        skip_serializing_if = "Option::is_none"
    )]
    pub no_unsupported_features: Option<UnsupportedFeaturesOptions>,
    /// `vue/no-unused-script-vars`.
    #[serde(
        rename = "vue/no-unused-script-vars",
        skip_serializing_if = "Option::is_none"
    )]
    pub no_unused_script_vars: Option<NoUnusedScriptVarsOptions>,
    /// `vue/prefer-const`.
    #[serde(rename = "vue/prefer-const", skip_serializing_if = "Option::is_none")]
    pub prefer_const: Option<PreferConstOptions>,
    /// `vue/v-on-handler-style`.
    #[serde(
        rename = "vue/v-on-handler-style",
        skip_serializing_if = "Option::is_none"
    )]
    pub v_on_handler_style: Option<VOnHandlerStyleConfig>,
    /// `a11y/heading-has-content`.
    #[serde(
        rename = "a11y/heading-has-content",
        skip_serializing_if = "Option::is_none"
    )]
    pub heading_has_content: Option<HeadingHasContentOptions>,
    /// `script/consistent-type-imports`.
    #[serde(
        rename = "script/consistent-type-imports",
        skip_serializing_if = "Option::is_none"
    )]
    pub consistent_type_imports: Option<ConsistentTypeImportsOptions>,
}

impl ConfiguredVueRuleOptions {
    /// Whether no configurable Vue rule has options.
    pub fn is_empty(&self) -> bool {
        self.max_props.is_none()
            && self.max_template_depth.is_none()
            && self.no_restricted_block.is_none()
            && self.no_restricted_call_after_await.is_none()
            && self.no_restricted_class.is_none()
            && self.no_restricted_component_names.is_none()
            && self.no_restricted_component_options.is_none()
            && self.no_restricted_custom_event.is_none()
            && self.no_restricted_html_elements.is_none()
            && self.no_restricted_props.is_none()
            && self.no_restricted_static_attribute.is_none()
            && self.deprecated_element.is_none()
            && self.no_restricted_v_bind.is_none()
            && self.no_restricted_v_on.is_none()
            && self.no_unsupported_features.is_none()
            && self.no_unused_script_vars.is_none()
            && self.prefer_const.is_none()
            && self.v_on_handler_style.is_none()
            && self.heading_has_content.is_none()
            && self.consistent_type_imports.is_none()
    }

    /// Apply a later config layer.
    pub fn merge_from(&mut self, overlay: &Self) {
        if overlay.max_props.is_some() {
            self.max_props = overlay.max_props.clone();
        }
        if overlay.max_template_depth.is_some() {
            self.max_template_depth = overlay.max_template_depth.clone();
        }
        if overlay.no_restricted_block.is_some() {
            self.no_restricted_block = overlay.no_restricted_block.clone();
        }
        if overlay.no_restricted_call_after_await.is_some() {
            self.no_restricted_call_after_await = overlay.no_restricted_call_after_await.clone();
        }
        if overlay.no_restricted_class.is_some() {
            self.no_restricted_class = overlay.no_restricted_class.clone();
        }
        if overlay.no_restricted_component_names.is_some() {
            self.no_restricted_component_names = overlay.no_restricted_component_names.clone();
        }
        if overlay.no_restricted_component_options.is_some() {
            self.no_restricted_component_options = overlay.no_restricted_component_options.clone();
        }
        if overlay.no_restricted_custom_event.is_some() {
            self.no_restricted_custom_event = overlay.no_restricted_custom_event.clone();
        }
        if overlay.no_restricted_html_elements.is_some() {
            self.no_restricted_html_elements = overlay.no_restricted_html_elements.clone();
        }
        if overlay.no_restricted_props.is_some() {
            self.no_restricted_props = overlay.no_restricted_props.clone();
        }
        if overlay.no_restricted_static_attribute.is_some() {
            self.no_restricted_static_attribute = overlay.no_restricted_static_attribute.clone();
        }
        if overlay.deprecated_element.is_some() {
            self.deprecated_element = overlay.deprecated_element.clone();
        }
        if overlay.no_restricted_v_bind.is_some() {
            self.no_restricted_v_bind = overlay.no_restricted_v_bind.clone();
        }
        if overlay.no_restricted_v_on.is_some() {
            self.no_restricted_v_on = overlay.no_restricted_v_on.clone();
        }
        if overlay.no_unsupported_features.is_some() {
            self.no_unsupported_features = overlay.no_unsupported_features.clone();
        }
        if overlay.no_unused_script_vars.is_some() {
            self.no_unused_script_vars = overlay.no_unused_script_vars.clone();
        }
        if overlay.prefer_const.is_some() {
            self.prefer_const = overlay.prefer_const.clone();
        }
        if overlay.v_on_handler_style.is_some() {
            self.v_on_handler_style = overlay.v_on_handler_style;
        }
        if overlay.heading_has_content.is_some() {
            self.heading_has_content = overlay.heading_has_content.clone();
        }
        if overlay.consistent_type_imports.is_some() {
            self.consistent_type_imports = overlay.consistent_type_imports;
        }
    }
}

impl super::ConfigLintRuleOptions {
    /// Options for the configurable Vue rules.
    #[inline]
    pub fn configured_vue(&self) -> &ConfiguredVueRuleOptions {
        &self.configured
    }
}
