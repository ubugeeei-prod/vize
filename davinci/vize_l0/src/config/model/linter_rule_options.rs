//! Typed per-rule lint options.
//!
//! A handful of lint rules accept project-local configuration so teams can
//! enforce their own architecture and design-system conventions through
//! `vize lint` instead of running a sidecar tool. Options live under
//! `linter.ruleOptions.<rule-name>` and are parsed into typed structs (no
//! untyped `serde_json::Value`) so the schema is discoverable and validation
//! stays strict.

use serde::{Deserialize, Serialize};

use crate::String;

mod attribute_hyphenation;
mod casing;
mod component_registration;
mod configured_vue;
mod consistent_type_imports;
mod content_directives;
mod define_macros_order;
mod eslint_vue_compatibility;
pub mod esquery;
mod html_button_has_type;
mod html_quotes;
mod html_self_closing;
mod hyphenation;
mod line_limits;
mod merge;
mod multi_word_component_names;
mod mustache_spacing;
mod next_tick_style;
mod no_mutating_props;
mod no_undefined_refs;
mod no_use_v_if_with_v_for;
mod prop_name_casing;
mod props_destructuring;
mod real_project_allowances;
mod restrictions;
mod script_unused;
mod sfc_element_order;
mod slot_name_casing;
mod stable;
mod strict_boolean;
mod tailwind;
mod tailwind_restrictions;
mod template_rules;
pub(super) mod type_aware;
mod v_bind_style;
mod v_on_event_hyphenation;
mod v_on_handler_style;
mod v_on_style;
mod v_slot_style;
mod valid_v_on;
mod valid_v_slot;

pub use attribute_hyphenation::{AttributeHyphenationConfig, AttributeHyphenationOptions};
pub use casing::{
    ComponentDefinitionNameCasingStyle, ComponentNameInTemplateCasingOptions,
    CustomEventNameCasing, CustomEventNameCasingOptions, TemplateComponentNameCasing,
};
pub use configured_vue::{
    CallAfterAwaitOptions, CallAfterAwaitSpec, ConfiguredVueRuleOptions,
    ConsistentTypeImportsOptions, MaxPropsOptions, MaxTemplateDepthOptions, RestrictedHtmlElement,
    RestrictedHtmlElementSpec, RestrictedHtmlElements, RestrictedNames, RestrictedStaticAttribute,
    RestrictedStaticAttributeSpec, RestrictedStaticAttributes, RestrictedStaticValue,
    RestrictedVOn, RestrictedVOnEntry, RestrictedVOnSpec, TypeImportFixStyle, TypeImportPreference,
    UnsupportedFeaturesOptions,
};
pub use define_macros_order::DefineMacrosOrderOptions;
pub use eslint_vue_compatibility::{
    BlockLangBlock, BlockLangNames, BlockLangOptions, EnforceStyleAttributeOptions,
    NoRestrictedSyntaxOptions, QuotePropsStyle, RestrictedSyntaxSelector, SortKeysOptions,
    SortKeysOrder, StyleAttributeMode,
};
pub use html_button_has_type::HtmlButtonHasTypeOptions;
pub use html_quotes::{HtmlQuoteStyle, HtmlQuotesConfig, HtmlQuotesOptions};
pub use html_self_closing::{
    HtmlSelfClosingHtmlOptions, HtmlSelfClosingOptions, HtmlSelfClosingStyle,
};
pub use hyphenation::HyphenationStyle;
pub use line_limits::{MaxLinesOptions, MaxLinesPerBlockOptions};
pub use multi_word_component_names::MultiWordComponentNamesOptions;
pub use mustache_spacing::MustacheInterpolationSpacingStyle;
pub use next_tick_style::NextTickStyleOption;
pub use no_mutating_props::NoMutatingPropsOptions;
pub use no_use_v_if_with_v_for::NoUseVIfWithVForOptions;
pub use prop_name_casing::{PropNameCasingOptions, PropNameCasingStyle};
pub use props_destructuring::{DefinePropsDestructuringOptions, PropsDestructureMode};
pub use real_project_allowances::{
    AnchorHasContentOptions, HeadingHasContentOptions, LabelHasForOptions,
    NoBareStringsInTemplateOptions, WarnCustomDirectiveOptions,
};
pub use restrictions::{
    MuseaDesignToken, MuseaPreferDesignTokensOptions, NoRestrictedGlobalsOptions,
    NoRestrictedMembersOptions, RestrictedGlobal, RestrictedMember,
};
pub use script_unused::{
    NoUnusedScriptVarsOptions, PreferConstDestructuring, PreferConstOptions, UnusedArgs,
    UnusedCaughtErrors, UnusedVarsScope,
};
pub use sfc_element_order::{SfcElementOrderGroup, SfcElementOrderOptions};
pub use slot_name_casing::SlotNameCasingStyle;
pub use strict_boolean::StrictBooleanExpressionsOptions;
pub use tailwind::{
    TailwindEntry, TailwindLineWrappingOptions, TailwindRuleOptions, TailwindSettings,
    TailwindUnknownClassesOptions,
};
pub use tailwind_restrictions::{
    TailwindClassPattern, TailwindClassRestriction, TailwindRestrictedClassesOptions,
};
pub use template_rules::{
    NoDuplicateAttributesOptions, NoLoneTemplateOptions, NoMultipleTemplateRootOptions,
    NoStaticInlineStylesOptions, NoUnusedComponentsOptions, NoVHtmlOptions, TemplateRuleOptions,
};
pub use v_bind_style::{VBindSameNameShorthand, VBindStyle, VBindStyleConfig, VBindStyleOptions};
pub use v_on_event_hyphenation::{VOnEventHyphenationConfig, VOnEventHyphenationOptions};
pub use v_on_handler_style::{
    VOnHandlerAllowed, VOnHandlerKind, VOnHandlerStyleConfig, VOnHandlerStyleOptions,
};
pub use v_on_style::VOnStyle;
pub use v_slot_style::{
    VSlotNamedStyle, VSlotStyle, VSlotStyleOptions, VSlotStyleValue, VSlotUniformStyle,
};

/// Per-rule configuration keyed by rule name.
///
/// Only the rules that actually accept options have typed fields; everything
/// else is ignored. The map is intentionally typed (rather than a free-form
/// `Value` bag) so unknown keys are rejected and the JSON schema is precise.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "kebab-case")]
pub struct LintRuleOptions {
    /// Options for `script/no-restricted-globals`.
    #[serde(rename = "script/no-restricted-globals")]
    pub no_restricted_globals: Option<NoRestrictedGlobalsOptions>,
    /// Options for `script/no-restricted-members`.
    #[serde(rename = "script/no-restricted-members")]
    pub no_restricted_members: Option<NoRestrictedMembersOptions>,
}

/// Full typed lint rule options parsed from config.
///
/// This wraps the stable public [`LintRuleOptions`] shape with new config-only
/// options, so existing Rust consumers can still construct `LintRuleOptions`
/// using the previous fields while the CLI and LSP can read newer rule options.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "kebab-case")]
pub struct ConfigLintRuleOptions {
    #[serde(flatten)]
    stable: LintRuleOptions,
    /// Options for `vue/require-component-registration`.
    #[serde(
        rename = "vue/require-component-registration",
        skip_serializing_if = "Option::is_none"
    )]
    require_component_registration: Option<component_registration::ComponentRegistrationOptions>,
    #[serde(rename = "vue/no-undefined-refs")]
    no_undefined_refs: Option<no_undefined_refs::NoUndefinedRefsOptions>,
    #[serde(
        rename = "html/no-empty-palpable-content",
        skip_serializing_if = "Option::is_none"
    )]
    no_empty_palpable_content: Option<content_directives::ContentDirectivesOptions>,
    #[serde(rename = "type/strict-boolean-expressions")]
    strict_boolean_expressions: Option<StrictBooleanExpressionsOptions>,
    /// Options for `script/define-props-destructuring`.
    #[serde(rename = "script/define-props-destructuring")]
    define_props_destructuring: Option<DefinePropsDestructuringOptions>,
    /// Options for `script/define-macros-order`.
    #[serde(rename = "script/define-macros-order")]
    define_macros_order: Option<DefineMacrosOrderOptions>,
    /// Casing of the `name` a component definition declares.
    #[serde(
        rename = "vue/component-definition-name-casing",
        skip_serializing_if = "Option::is_none"
    )]
    component_definition_name_casing: Option<ComponentDefinitionNameCasingStyle>,
    /// Options for `vue/component-name-in-template-casing`.
    #[serde(rename = "vue/component-name-in-template-casing")]
    component_name_in_template_casing: Option<ComponentNameInTemplateCasingOptions>,
    /// Options for `script/custom-event-name-casing`.
    #[serde(rename = "script/custom-event-name-casing")]
    custom_event_name_casing: Option<CustomEventNameCasingOptions>,
    /// Casing of the component's own declared prop names.
    #[serde(
        rename = "vue/prop-name-casing",
        skip_serializing_if = "Option::is_none"
    )]
    prop_name_casing: Option<PropNameCasingOptions>,
    /// Casing of rendered `<slot name>` outlet names.
    #[serde(
        rename = "vue/slot-name-casing",
        skip_serializing_if = "Option::is_none"
    )]
    slot_name_casing: Option<SlotNameCasingStyle>,
    /// Options for `vue/no-mutating-props`.
    #[serde(rename = "vue/no-mutating-props")]
    no_mutating_props: Option<NoMutatingPropsOptions>,
    /// Component names exempt from `vue/multi-word-component-names`.
    #[serde(rename = "vue/multi-word-component-names")]
    multi_word_component_names: Option<MultiWordComponentNamesOptions>,
    /// Button type values accepted by `vue/html-button-has-type`.
    #[serde(rename = "vue/html-button-has-type")]
    html_button_has_type: Option<HtmlButtonHasTypeOptions>,
    /// Whether `v-if` may reference the iteration variables from a sibling `v-for`.
    #[serde(rename = "vue/no-use-v-if-with-v-for")]
    no_use_v_if_with_v_for: Option<NoUseVIfWithVForOptions>,
    /// Exact custom directives known to be registered by the application.
    #[serde(rename = "vue/warn-custom-directive")]
    warn_custom_directive: Option<WarnCustomDirectiveOptions>,
    /// Project-local translated literals and patterns.
    #[serde(rename = "vue/no-bare-strings-in-template")]
    no_bare_strings_in_template: Option<NoBareStringsInTemplateOptions>,
    /// Custom components that always expose accessible anchor content.
    #[serde(rename = "a11y/anchor-has-content")]
    anchor_has_content: Option<AnchorHasContentOptions>,
    /// Custom components that render native label controls.
    #[serde(rename = "a11y/label-has-for")]
    label_has_for: Option<LabelHasForOptions>,
    /// Style modes accepted by `vue/enforce-style-attribute`.
    #[serde(rename = "vue/enforce-style-attribute")]
    enforce_style_attribute: Option<EnforceStyleAttributeOptions>,
    /// ESTree node selectors rejected by `vue/no-restricted-syntax`.
    #[serde(rename = "vue/no-restricted-syntax")]
    no_restricted_syntax: Option<NoRestrictedSyntaxOptions>,
    /// Property quoting policy for `vue/quote-props`.
    #[serde(rename = "vue/quote-props")]
    quote_props: Option<QuotePropsStyle>,
    /// Ordering policy for `vue/sort-keys`.
    #[serde(rename = "vue/sort-keys")]
    sort_keys: Option<SortKeysOptions>,
    /// Options for `vue/sfc-element-order`.
    #[serde(rename = "vue/sfc-element-order")]
    sfc_element_order: Option<SfcElementOrderOptions>,
    /// Options for `vue/html-self-closing`.
    #[serde(rename = "vue/html-self-closing")]
    html_self_closing: Option<HtmlSelfClosingOptions>,
    /// Options for `vue/html-quotes`.
    #[serde(rename = "vue/html-quotes")]
    html_quotes: Option<HtmlQuotesConfig>,
    /// Options for `vue/mustache-interpolation-spacing`.
    #[serde(rename = "vue/mustache-interpolation-spacing")]
    mustache_interpolation_spacing: Option<MustacheInterpolationSpacingStyle>,
    /// Options for `vue/v-on-event-hyphenation`.
    #[serde(rename = "vue/v-on-event-hyphenation")]
    v_on_event_hyphenation: Option<VOnEventHyphenationConfig>,
    /// Options for `vue/v-bind-style`.
    #[serde(rename = "vue/v-bind-style")]
    v_bind_style: Option<VBindStyleConfig>,
    /// Options for `vue/v-on-style`.
    #[serde(rename = "vue/v-on-style")]
    v_on_style: Option<VOnStyle>,
    /// Options for `vue/v-slot-style`.
    #[serde(rename = "vue/v-slot-style")]
    v_slot_style: Option<VSlotStyle>,
    /// Options for `vue/attribute-hyphenation`.
    #[serde(rename = "vue/attribute-hyphenation")]
    attribute_hyphenation: Option<AttributeHyphenationConfig>,
    #[serde(rename = "vue/valid-v-on", skip_serializing_if = "Option::is_none")]
    valid_v_on: Option<valid_v_on::ValidVOnOptions>,
    #[serde(rename = "vue/valid-v-slot", skip_serializing_if = "Option::is_none")]
    valid_v_slot: Option<valid_v_slot::ValidVSlotOptions>,
    /// Options for `musea/prefer-design-tokens`.
    #[serde(rename = "musea/prefer-design-tokens")]
    musea_prefer_design_tokens: Option<MuseaPreferDesignTokensOptions>,
    #[serde(rename = "vue/block-lang", skip_serializing_if = "Option::is_none")]
    block_lang: Option<BlockLangOptions>,
    #[serde(rename = "max-lines", skip_serializing_if = "Option::is_none")]
    max_lines: Option<MaxLinesOptions>,
    #[serde(
        rename = "vue/max-lines-per-block",
        skip_serializing_if = "Option::is_none"
    )]
    max_lines_per_block: Option<MaxLinesPerBlockOptions>,
    #[serde(
        rename = "vue/next-tick-style",
        deserialize_with = "next_tick_style::present",
        skip_serializing_if = "Option::is_none"
    )]
    next_tick_style: Option<NextTickStyleOption>,
    /// Configurable Vue rules that check nothing until a project names a limit.
    #[serde(flatten)]
    configured: configured_vue::ConfiguredVueRuleOptions,
    /// eslint-plugin-vue template rules that keep their defaults until configured.
    #[serde(flatten)]
    template_rules: TemplateRuleOptions,
    #[serde(flatten)]
    tailwind: TailwindRuleOptions,
    #[serde(
        rename = "ecosystem/tailwind-no-restricted-classes",
        skip_serializing_if = "Option::is_none"
    )]
    tailwind_restrictions: Option<TailwindRestrictedClassesOptions>,
    /// Options for the typescript-eslint type-aware rules.
    #[serde(flatten)]
    type_aware: type_aware::TypeAwareRuleOptions,
}
impl ConfigLintRuleOptions {
    /// Build full config options from the stable public subset.
    #[inline]
    pub fn from_stable_options(stable: LintRuleOptions) -> Self {
        Self {
            stable,
            ..Self::default()
        }
    }

    /// Configured allowances; options alone do not enable the rule.
    pub fn strict_boolean_expressions(&self) -> Option<StrictBooleanExpressionsOptions> {
        self.strict_boolean_expressions
    }

    /// Stable subset exposed by the original `load_linter_rule_options` API.
    #[inline]
    pub fn stable_options(&self) -> &LintRuleOptions {
        &self.stable
    }

    /// Whether no rule options are configured.
    #[inline]
    pub fn is_empty(&self) -> bool {
        self.strict_boolean_expressions.is_none()
            && self.no_empty_palpable_content.is_none()
            && self.stable.is_empty()
            && self.define_props_destructuring.is_none()
            && self.define_macros_order.is_none()
            && self.component_definition_name_casing.is_none()
            && self.component_name_in_template_casing.is_none()
            && self.custom_event_name_casing.is_none()
            && self.prop_name_casing.is_none()
            && self.slot_name_casing.is_none()
            && self.no_mutating_props.is_none()
            && self.multi_word_component_names.is_none()
            && self.html_button_has_type.is_none()
            && self.no_use_v_if_with_v_for.is_none()
            && self.warn_custom_directive.is_none()
            && self.no_bare_strings_in_template.is_none()
            && self.anchor_has_content.is_none()
            && self.label_has_for.is_none()
            && self.enforce_style_attribute.is_none()
            && self.no_restricted_syntax.is_none()
            && self.quote_props.is_none()
            && self.sort_keys.is_none()
            && self.sfc_element_order.is_none()
            && self.html_self_closing.is_none()
            && self.html_quotes.is_none()
            && self.mustache_interpolation_spacing.is_none()
            && self.v_on_event_hyphenation.is_none()
            && self.v_bind_style.is_none()
            && self.v_on_style.is_none()
            && self.v_slot_style.is_none()
            && self.attribute_hyphenation.is_none()
            && self.valid_v_on.is_none()
            && self.valid_v_slot.is_none()
            && self.musea_prefer_design_tokens.is_none()
            && self.require_component_registration.is_none()
            && self.no_undefined_refs.is_none()
            && self.block_lang.is_none()
            && self.max_lines.is_none()
            && self.max_lines_per_block.is_none()
            && self.next_tick_style.is_none()
            && self.configured.is_empty()
            && self.template_rules.is_empty()
            && self.tailwind.is_empty()
            && self.tailwind_restrictions.is_none()
            && self.type_aware.is_empty()
    }

    /// Globally registered components permitted by the registration rule.
    pub fn component_registration_globals(&self) -> Option<&[String]> {
        self.require_component_registration
            .as_ref()
            .map(|options| options.globals.as_slice())
    }

    /// `ignorePatterns` of the registration rule; empty when unconfigured.
    pub fn component_registration_ignore_patterns(&self) -> &[String] {
        self.require_component_registration
            .as_ref()
            .map_or(&[], |options| options.ignore_patterns.as_slice())
    }

    /// Configured deny list for `script/no-restricted-globals`.
    #[inline]
    pub fn restricted_globals(&self) -> Vec<(String, Option<String>)> {
        self.stable.restricted_globals()
    }

    /// Exact bare directive names that supply an element's visible content.
    pub fn palpable_content_directives(&self) -> Option<&[String]> {
        self.no_empty_palpable_content
            .as_ref()
            .map(|options| options.content_directives.as_slice())
    }

    /// Configured deny list for `script/no-restricted-members`.
    #[inline]
    pub fn restricted_members(&self) -> Vec<(String, String, Option<String>)> {
        self.stable.restricted_members()
    }

    /// Configured style for `script/define-props-destructuring`.
    #[inline]
    pub fn define_props_destructuring(&self) -> Option<PropsDestructureMode> {
        self.define_props_destructuring
            .map(|options| options.destructure)
    }

    /// Configured macro order for `script/define-macros-order`.
    #[inline]
    pub fn define_macros_order(&self) -> Option<DefineMacrosOrderOptions> {
        self.define_macros_order.clone()
    }

    /// Configured casing for the component's own prop declarations.
    pub fn prop_name_casing(&self) -> Option<PropNameCasingStyle> {
        self.prop_name_casing.map(|options| options.casing)
    }

    /// Configured casing for rendered slot outlet names.
    pub fn slot_name_casing(&self) -> Option<SlotNameCasingStyle> {
        self.slot_name_casing
    }

    /// Configured options for `vue/no-mutating-props`.
    #[inline]
    pub fn no_mutating_props(&self) -> Option<NoMutatingPropsOptions> {
        self.no_mutating_props
    }

    /// Configured button type values for `vue/html-button-has-type`.
    #[inline]
    pub fn html_button_has_type(&self) -> Option<HtmlButtonHasTypeOptions> {
        self.html_button_has_type
    }

    /// Configured iteration-variable policy for `vue/no-use-v-if-with-v-for`.
    #[inline]
    pub fn no_use_v_if_with_v_for(&self) -> Option<NoUseVIfWithVForOptions> {
        self.no_use_v_if_with_v_for
    }

    /// Configured custom-directive exemptions.
    pub fn warn_custom_directive(&self) -> Option<&WarnCustomDirectiveOptions> {
        self.warn_custom_directive.as_ref()
    }

    /// Configured bare-string allowlist. An omitted `allowlist` retains the
    /// upstream punctuation defaults; an authored empty list clears them.
    pub fn no_bare_strings_in_template(&self) -> Option<&NoBareStringsInTemplateOptions> {
        self.no_bare_strings_in_template.as_ref()
    }

    /// Configured custom components that provide accessible anchor content.
    pub fn anchor_has_content(&self) -> Option<&AnchorHasContentOptions> {
        self.anchor_has_content.as_ref()
    }

    /// Configured custom components that count as nested label controls.
    pub fn label_has_for(&self) -> Option<&LabelHasForOptions> {
        self.label_has_for.as_ref()
    }

    /// Configured block order for `vue/sfc-element-order`.
    #[inline]
    pub fn sfc_element_order(&self) -> Option<SfcElementOrderOptions> {
        self.sfc_element_order.clone()
    }

    /// Configured self-closing style for `vue/html-self-closing`.
    #[inline]
    pub fn html_self_closing(&self) -> Option<HtmlSelfClosingOptions> {
        self.html_self_closing
    }

    /// Configured quote style and escaping policy for `vue/html-quotes`.
    #[inline]
    pub fn html_quotes(&self) -> Option<HtmlQuotesConfig> {
        self.html_quotes
    }

    /// Configured spacing inside Vue mustache interpolations.
    #[inline]
    pub fn mustache_interpolation_spacing(&self) -> Option<MustacheInterpolationSpacingStyle> {
        self.mustache_interpolation_spacing
    }

    /// Configured style for `vue/v-on-event-hyphenation`.
    #[inline]
    pub fn v_on_event_hyphenation(&self) -> Option<HyphenationStyle> {
        self.v_on_event_hyphenation
            .as_ref()
            .map(VOnEventHyphenationConfig::style)
    }

    /// Configured event-name style and literal substring exemptions.
    pub fn v_on_event_hyphenation_options(&self) -> Option<VOnEventHyphenationOptions> {
        self.v_on_event_hyphenation
            .as_ref()
            .map(VOnEventHyphenationConfig::options)
    }
}

#[cfg(test)]
mod real_project_allowances_tests;
#[cfg(test)]
mod tests;
