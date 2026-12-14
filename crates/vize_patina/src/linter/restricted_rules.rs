//! Builder methods that thread project-local options into configurable rules.
//!
//! These rules are `&'static` singletons in the registry, so a configured rule
//! is built as a boxed instance and stored in [`Linter::script_rule_overrides`];
//! the script-rule dispatch prefers the override over the static singleton.
//!
//! Refs: #1891 (project-local custom rules during migration).

use super::config::Linter;
use crate::preset::LintPreset;
use crate::rules::opinionated::vue::{
    ComponentCasing, ComponentNameInTemplateCasing, ComponentNameInTemplateCasingNuxt,
    HtmlButtonHasType, HtmlSelfClosing, HtmlSelfClosingNuxt, HtmlSelfClosingOptions,
    SlotNameCasing, VOnEventHyphenation, VOnEventHyphenationStyle,
};
use crate::rules::script::{CustomEventNameCasing, EventNameCasing};
use crate::rules::script::{DefineMacrosOrder, NoRestrictedMembers, RestrictedGlobals};
use crate::rules::vue::{
    AttributeHyphenation, HtmlQuotes, HyphenationStyle, MultiWordComponentNames,
    MustacheInterpolationSpacing, MustacheInterpolationSpacingStyle, NoMutatingProps,
    NoMutatingPropsOptions, NoUseVIfWithVFor, PropNameCasing, PropNameCasingOption,
    SfcElementOrder, SfcElementOrderOptions, SlotNameCasingStyle, VBindStyle, VBindStyleOption,
    VOnStyle, VOnStyleOption, VSlotStyle,
};
use vize_l0::{String, config::NoBareStringsInTemplateOptions as BareStringsOptions};

impl Linter {
    /// Configure exact component-name exemptions without enabling the rule.
    pub fn with_multi_word_component_name_ignores(mut self, ignores: Vec<String>) -> Self {
        if self.registry.has_rule("vue/multi-word-component-names") {
            self.registry
                .replace(Box::new(MultiWordComponentNames::with_ignores(ignores)));
        }
        self
    }

    /// Configure custom directives known to be registered by the application.
    pub fn with_warn_custom_directive_ignore(mut self, names: Vec<String>) -> Self {
        if self.registry.has_rule("vue/warn-custom-directive") {
            self.registry.replace(Box::new(
                crate::rules::vue::WarnCustomDirective::with_ignore(names),
            ));
        }
        self
    }

    /// Configure the exact bare-string allowlist without enabling the rule.
    pub fn with_no_bare_strings_allowlist(self, allowlist: Option<Vec<String>>) -> Self {
        self.with_no_bare_strings_options(&BareStringsOptions {
            allowlist,
            ..BareStringsOptions::default()
        })
    }

    /// Configure every `vue/no-bare-strings-in-template` option without enabling the rule.
    pub fn with_no_bare_strings_options(mut self, options: &BareStringsOptions) -> Self {
        if self.registry.has_rule("vue/no-bare-strings-in-template") {
            self.registry.replace(Box::new(
                crate::rules::vue::NoBareStringsInTemplate::with_options(options),
            ));
        }
        self
    }

    /// Configure components that always provide accessible anchor content.
    pub fn with_anchor_accessible_children(mut self, components: Vec<String>) -> Self {
        if self.registry.has_rule("a11y/anchor-has-content") {
            self.registry.replace(Box::new(
                crate::rules::a11y::AnchorHasContent::with_accessible_children(components),
            ));
        }
        self
    }

    /// Configure every `a11y/anchor-has-content` option.
    pub fn with_anchor_has_content_options(
        mut self,
        options: &vize_l0::config::AnchorHasContentOptions,
    ) -> Self {
        if self.registry.has_rule("a11y/anchor-has-content") {
            self.registry.replace(Box::new(
                crate::rules::a11y::AnchorHasContent::from_options(options),
            ));
        }
        self
    }

    /// Configure components that render a native form control for labels.
    pub fn with_label_control_components(mut self, components: Vec<String>) -> Self {
        if self.registry.has_rule("a11y/label-has-for") {
            self.registry.replace(Box::new(
                crate::rules::a11y::LabelHasFor::with_control_components(components),
            ));
        }
        self
    }

    /// Configure Boolean defaults without enabling an unselected script rule.
    pub fn with_no_boolean_default(
        mut self,
        policy: vize_l0::config::BooleanDefaultPolicy,
    ) -> Self {
        self.script_rule_overrides.insert(
            "script/no-boolean-default",
            Box::new(crate::rules::script::NoBooleanDefault::configured(policy)),
        );
        self
    }

    /// Configure `script/define-macros-order` without enabling the rule.
    #[inline]
    pub fn with_define_macros_order(
        mut self,
        options: vize_l0::config::DefineMacrosOrderOptions,
    ) -> Self {
        self.script_rule_overrides.insert(
            "script/define-macros-order",
            Box::new(DefineMacrosOrder::configured(options)),
        );
        self
    }

    /// Configure custom event modifiers without enabling an unselected rule.
    pub fn with_valid_v_on_modifiers(mut self, modifiers: Vec<String>) -> Self {
        if self.registry.has_rule("vue/valid-v-on") {
            self.registry
                .replace(Box::new(crate::rules::vue::ValidVOn::with_modifiers(
                    modifiers,
                )));
        }
        self
    }

    /// Configure slot modifiers without enabling an unselected rule.
    pub fn with_valid_v_slot_allow_modifiers(mut self, allow_modifiers: bool) -> Self {
        if self.registry.has_rule("vue/valid-v-slot") {
            if allow_modifiers {
                self.registry
                    .replace(Box::new(crate::rules::vue::ValidVSlot::allowing_modifiers()));
            } else {
                self.registry
                    .replace(Box::new(crate::rules::vue::ValidVSlot));
            }
        }
        self
    }

    /// Configure `script/define-props-destructuring` without enabling the rule.
    #[inline]
    pub fn with_define_props_destructuring(
        mut self,
        mode: vize_l0::config::PropsDestructureMode,
    ) -> Self {
        self.script_rule_overrides.insert(
            "script/define-props-destructuring",
            Box::new(crate::rules::script::DefinePropsDestructuring::configured(
                mode,
            )),
        );
        self
    }

    /// Configure known content-providing directives without enabling the rule.
    pub fn with_palpable_content_directives(mut self, names: Vec<String>) -> Self {
        if self.registry.has_rule("html/no-empty-palpable-content") {
            if names.is_empty() {
                self.registry
                    .replace(Box::new(crate::rules::html::NoEmptyPalpableContent));
            } else {
                self.registry.replace(Box::new(
                    crate::rules::html::NoEmptyPalpableContent::with_content_directives(names),
                ));
            }
        }
        self
    }

    /// Configure strict boolean allowances without enabling the opt-in rule.
    pub fn with_strict_boolean_expressions_options(
        mut self,
        options: vize_l0::config::StrictBooleanExpressionsOptions,
    ) -> Self {
        self.strict_boolean_options = options;
        self
    }

    /// Options for the typescript-eslint type-aware rules, keyed as in
    /// `linter.ruleOptions`.
    pub fn with_type_aware_rule_options(
        mut self,
        options: vize_l0::config::TypeAwareRuleOptions,
    ) -> Self {
        self.type_aware_options = options;
        self
    }

    /// Configure the deny list for `script/no-restricted-globals`.
    ///
    /// Each entry is `(name, optional message)`. A non-empty list **replaces**
    /// the rule's built-in defaults; an empty list leaves the defaults in place.
    /// Enabling the rule itself is still governed by the usual rule-enable
    /// configuration; this only customizes its data.
    #[inline]
    pub fn with_restricted_globals(mut self, globals: Vec<(String, Option<String>)>) -> Self {
        if globals.is_empty() {
            return self;
        }
        self.script_rule_overrides.insert(
            "script/no-restricted-globals",
            Box::new(RestrictedGlobals::configured(globals)),
        );
        self
    }

    /// Configure the member-access deny list for `script/no-restricted-members`.
    ///
    /// Each entry is `(object, property, optional message)`. The rule is off
    /// unless this list is non-empty (there is no built-in default).
    #[inline]
    pub fn with_restricted_members(
        mut self,
        members: Vec<(String, String, Option<String>)>,
    ) -> Self {
        if members.is_empty() {
            return self;
        }
        self.script_rule_overrides.insert(
            "script/no-restricted-members",
            Box::new(NoRestrictedMembers::configured(members)),
        );
        self
    }

    /// Apply both project-local script-rule deny lists in one call.
    #[inline]
    pub fn with_restricted_rules(
        self,
        globals: Vec<(String, Option<String>)>,
        members: Vec<(String, String, Option<String>)>,
    ) -> Self {
        self.with_restricted_globals(globals)
            .with_restricted_members(members)
    }

    /// Configure `vue/component-name-in-template-casing`.
    #[inline]
    pub fn with_component_name_in_template_casing(self, casing: ComponentCasing) -> Self {
        self.with_component_name_in_template_casing_policy(casing, true, Vec::new())
    }

    /// Configure authored registration scope without enabling the rule.
    pub fn with_component_name_in_template_casing_policy(
        self,
        casing: ComponentCasing,
        registered_components_only: bool,
        globals: Vec<String>,
    ) -> Self {
        self.with_component_name_in_template_casing_rule(
            ComponentNameInTemplateCasing::new(casing)
                .with_registered_components_only(registered_components_only)
                .with_globals(globals),
        )
    }

    /// Install a completely configured `vue/component-name-in-template-casing`.
    pub fn with_component_name_in_template_casing_rule(
        mut self,
        policy: ComponentNameInTemplateCasing,
    ) -> Self {
        if matches!(self.preset, Some(LintPreset::Nuxt)) {
            self.registry
                .replace(Box::new(ComponentNameInTemplateCasingNuxt::with_policy(
                    policy,
                )));
        } else {
            self.registry.replace(Box::new(policy));
        }
        self
    }

    /// Configure `vue/html-self-closing`.
    #[inline]
    pub fn with_html_self_closing_options(mut self, options: HtmlSelfClosingOptions) -> Self {
        if matches!(self.preset, Some(LintPreset::Nuxt)) {
            self.registry
                .replace(Box::new(HtmlSelfClosingNuxt::new(options)));
        } else {
            self.registry
                .replace(Box::new(HtmlSelfClosing::new(options)));
        }
        self
    }

    /// Configure `vue/html-quotes` without enabling an unselected rule.
    #[inline]
    pub fn with_html_quotes(mut self, options: HtmlQuotes) -> Self {
        if self.registry.has_rule("vue/html-quotes") {
            self.registry.replace(Box::new(options));
        }
        self
    }

    /// Configure `vue/mustache-interpolation-spacing` without enabling an unselected rule.
    #[inline]
    pub fn with_mustache_interpolation_spacing(
        mut self,
        style: MustacheInterpolationSpacingStyle,
    ) -> Self {
        if self.registry.has_rule("vue/mustache-interpolation-spacing") {
            self.registry
                .replace(Box::new(MustacheInterpolationSpacing { style }));
        }
        self
    }

    /// Configure declared prop casing without enabling an unselected rule.
    pub fn with_prop_name_casing(mut self, casing: PropNameCasingOption) -> Self {
        if self.registry.has_rule("vue/prop-name-casing") {
            self.registry.replace(Box::new(PropNameCasing { casing }));
        }
        self
    }

    /// Configure rendered slot outlet casing without enabling an unselected rule.
    pub fn with_slot_name_casing(mut self, style: SlotNameCasingStyle) -> Self {
        if self.registry.has_rule("vue/slot-name-casing") {
            self.registry
                .replace(Box::new(SlotNameCasing::configured(style)));
        }
        self
    }

    /// Configure `vue/no-mutating-props`.
    #[inline]
    pub fn with_no_mutating_props_options(mut self, options: NoMutatingPropsOptions) -> Self {
        self.registry
            .replace(Box::new(NoMutatingProps::new(options)));
        self
    }

    /// Configure accepted values for `vue/html-button-has-type` without enabling the rule.
    pub fn with_html_button_has_type_options(
        mut self,
        button: bool,
        submit: bool,
        reset: bool,
    ) -> Self {
        if self.registry.has_rule("vue/html-button-has-type") {
            self.registry
                .replace(Box::new(HtmlButtonHasType::configured(
                    button, submit, reset,
                )));
        }
        self
    }

    /// Configure `vue/no-use-v-if-with-v-for` without enabling the rule.
    pub fn with_no_use_v_if_with_v_for_options(mut self, allow_using_iteration_var: bool) -> Self {
        if self.registry.has_rule("vue/no-use-v-if-with-v-for") {
            self.registry.replace(Box::new(NoUseVIfWithVFor::configured(
                allow_using_iteration_var,
            )));
        }
        self
    }

    /// Configure global component names without enabling the rule.
    pub fn with_component_registration_globals(self, globals: Vec<String>) -> Self {
        self.with_component_registration_options(globals, &[])
    }

    /// Configure global component names and `ignorePatterns` without enabling
    /// the rule.
    pub fn with_component_registration_options(
        mut self,
        globals: Vec<String>,
        ignore_patterns: &[String],
    ) -> Self {
        if self.registry.has_rule("vue/require-component-registration") {
            self.registry.replace(Box::new(
                crate::rules::opinionated::vue::RequireComponentRegistration::configured(
                    globals,
                    ignore_patterns,
                    matches!(self.preset, Some(LintPreset::Nuxt)),
                ),
            ));
        }
        self
    }

    /// Configure names defined for every template without enabling the rule.
    pub fn with_undefined_ref_globals(mut self, globals: Vec<String>) -> Self {
        if self.registry.has_rule("vue/no-undefined-refs") {
            self.registry
                .replace(crate::rules::vue::NoUndefinedRefs::with_globals(globals));
        }
        self
    }

    /// Configure `vue/sfc-element-order`.
    #[inline]
    pub fn with_sfc_element_order_options(mut self, options: SfcElementOrderOptions) -> Self {
        self.registry
            .replace(Box::new(SfcElementOrder::new(options)));
        self
    }

    /// Configure `vue/v-on-event-hyphenation`.
    #[inline]
    pub fn with_v_on_event_hyphenation(mut self, style: VOnEventHyphenationStyle) -> Self {
        if self.registry.has_rule("vue/v-on-event-hyphenation") {
            self.registry
                .replace(Box::new(VOnEventHyphenation::new(style)));
        }
        self
    }

    /// Configure style and literal exemptions without enabling an unselected rule.
    pub fn with_v_on_event_hyphenation_options(
        self,
        style: VOnEventHyphenationStyle,
        ignore: Vec<String>,
    ) -> Self {
        self.with_v_on_event_hyphenation_policy(style, ignore, false)
    }

    /// Configure the complete event policy without enabling an unselected rule.
    pub fn with_v_on_event_hyphenation_policy(
        mut self,
        style: VOnEventHyphenationStyle,
        ignore: Vec<String>,
        autofix: bool,
    ) -> Self {
        if self.registry.has_rule("vue/v-on-event-hyphenation") {
            self.registry.replace(Box::new(
                VOnEventHyphenation::with_ignore(style, ignore).with_autofix(autofix),
            ));
        }
        self
    }

    /// Configure `vue/v-on-style` without enabling an unselected rule.
    #[inline]
    pub fn with_v_on_style(mut self, style: VOnStyleOption) -> Self {
        self.registry.replace(Box::new(VOnStyle { style }));
        self
    }

    /// Configure `vue/v-slot-style` without enabling an unselected rule.
    #[inline]
    pub fn with_v_slot_style(mut self, style: VSlotStyle) -> Self {
        if self.registry.has_rule("vue/v-slot-style") {
            self.registry.replace(Box::new(style));
        }
        self
    }

    /// Configure `vue/v-bind-style` without enabling an unselected rule.
    #[inline]
    pub fn with_v_bind_style(mut self, style: VBindStyleOption) -> Self {
        self.registry.replace(Box::new(VBindStyle { style }));
        self
    }

    /// Configure `vue/attribute-hyphenation` without enabling an unselected rule.
    #[inline]
    pub fn with_attribute_hyphenation(mut self, style: HyphenationStyle) -> Self {
        if self.registry.has_rule("vue/attribute-hyphenation") {
            self.registry
                .replace(Box::new(AttributeHyphenation::new(style)));
        }
        self
    }

    /// Configure additional literal exemptions while retaining the rule's built-in defaults.
    #[inline]
    pub fn with_attribute_hyphenation_options(
        self,
        style: HyphenationStyle,
        ignore: Vec<vize_l0::String>,
    ) -> Self {
        self.with_attribute_hyphenation_policy(style, ignore, Vec::new())
    }

    /// Configure one complete literal attribute/tag policy without enabling an unselected rule.
    #[inline]
    pub fn with_attribute_hyphenation_policy(
        mut self,
        style: HyphenationStyle,
        ignore: Vec<vize_l0::String>,
        ignore_tags: Vec<vize_l0::String>,
    ) -> Self {
        if self.registry.has_rule("vue/attribute-hyphenation") {
            let mut rule = AttributeHyphenation::new(style);
            rule.ignore.extend(ignore);
            rule.ignore_tags = ignore_tags;
            self.registry.replace(Box::new(rule));
        }
        self
    }

    /// Configure `script/custom-event-name-casing`.
    #[inline]
    pub fn with_custom_event_name_casing(mut self, casing: EventNameCasing) -> Self {
        self.script_rule_overrides.insert(
            "script/custom-event-name-casing",
            Box::new(CustomEventNameCasing::new(casing)),
        );
        self
    }
}
