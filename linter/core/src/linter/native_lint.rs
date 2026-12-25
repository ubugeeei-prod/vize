//! Lints through native callbacks: which configured instances run, and refusal
//! of everything this route does not provide.

use super::Linter;
use crate::LintResult;
use vize_linter_rule::native::sfc::{
    NativeSfcLintRefusal as Refusal, NativeSfcSetupCallback, NativeSfcTemplateCallback,
};
use vize_linter_rule::native::template::{NativeTemplateLintRefusal, NativeTemplateRule};
use vize_linter_rule::native::{self, NativeLintPolicy};
use vize_shared_lib::{Allocator, String};

impl Linter {
    /// The settings a native callback host reads.
    pub(crate) fn native_lint_policy(&self) -> NativeLintPolicy<'_> {
        NativeLintPolicy {
            locale: self.locale,
            help_level: self.help_level,
            requested_vue_version: self.requested_vue_version,
            requested_vapor_mode: self.requested_vapor_mode,
            severity_overrides: &self.severity_overrides,
            issuer: core::ptr::from_ref(self).addr(),
        }
    }

    /// Lint the exact original bare template through genuine native callbacks.
    /// Every enabled unprovided rule or unsupported input context refuses the
    /// entire result. The ordinary public/default lint route stays unchanged.
    pub fn lint_native_template(
        &self,
        source: &str,
        filename: &str,
    ) -> Result<LintResult, NativeTemplateLintRefusal> {
        let allocator = Allocator::with_capacity((source.len() * 4).max(self.initial_capacity));
        self.lint_native_template_with_allocator(&allocator, source, filename)
    }

    /// Reuse a caller's real arena without dropping original source custody.
    pub fn lint_native_template_with_allocator<'a>(
        &self,
        allocator: &'a Allocator,
        source: &'a str,
        filename: &str,
    ) -> Result<LintResult, NativeTemplateLintRefusal> {
        let callbacks = self.native_template_callbacks()?;
        native::template::lint(
            self.native_lint_policy(),
            &callbacks,
            allocator,
            source,
            filename,
        )
    }

    fn native_template_callbacks(
        &self,
    ) -> Result<Vec<(&'static str, &dyn NativeTemplateRule)>, NativeTemplateLintRefusal> {
        if let Some(requested) = self.requested_vue_version
            && !requested.uses_vue3_behavior()
        {
            return Err(NativeTemplateLintRefusal::UnsupportedVueVersion { requested });
        }
        if self.requested_vapor_mode == Some(true) {
            return Err(NativeTemplateLintRefusal::UnsupportedVaporMode { requested: true });
        }
        // Preserve disabled precedence and refuse requested names that never
        // became a registry callback, including unknown/external rule names.
        if let Some(requested) = &self.enabled_rules {
            let mut names: Vec<_> = requested
                .iter()
                .filter(|name| self.is_rule_enabled(name))
                .collect();
            names.sort();
            for name in names {
                if !self.registry.has_rule(name) {
                    return Err(NativeTemplateLintRefusal::UnprovidedRule { rule: name.clone() });
                }
            }
        }
        for name in self
            .script_rules
            .iter()
            .chain(self.css_rules)
            .chain(self.musea_rules)
        {
            if self.is_rule_enabled(name) {
                return Err(NativeTemplateLintRefusal::UnprovidedRule {
                    rule: String::new(name),
                });
            }
        }
        let mut callbacks = Vec::new();
        for rule in self.registry.rules() {
            let name = rule.meta().name;
            if !self.is_rule_enabled(name) {
                continue;
            }
            let callback = rule.as_native_template_rule().ok_or_else(|| {
                NativeTemplateLintRefusal::UnprovidedRule {
                    rule: String::new(name),
                }
            })?;
            callbacks.push((name, callback));
        }
        Ok(callbacks)
    }

    /// Explicit native original-SFC entry. Every enabled unprovided instance
    /// refuses; this never changes the ordinary/default public product path.
    pub fn lint_native_sfc(&self, source: &str, filename: &str) -> Result<LintResult, Refusal> {
        let allocator = Allocator::with_capacity((source.len() * 4).max(self.initial_capacity));
        self.lint_native_sfc_with_allocator(&allocator, source, filename)
    }

    /// Lints one original SFC with caller-owned allocation and exact configured rules.
    pub fn lint_native_sfc_with_allocator<'a>(
        &self,
        allocator: &'a Allocator,
        source: &'a str,
        filename: &str,
    ) -> Result<LintResult, Refusal> {
        // Select from actual enabled instances before parsing. A refusal never
        // retries the other owner model or the legacy SFC parser.
        if self.registry.rules().iter().any(|rule| {
            self.is_rule_enabled(rule.meta().name) && rule.as_native_sfc_template_rule().is_some()
        }) {
            return native::sfc::lint_template(
                self.native_lint_policy(),
                &self.native_sfc_template_callbacks()?,
                allocator,
                source,
                filename,
            );
        }
        let callbacks = self.native_sfc_callbacks()?;
        native::sfc::lint_setup(
            self.native_lint_policy(),
            callbacks,
            allocator,
            source,
            filename,
        )
    }

    fn native_sfc_callbacks(&self) -> Result<Vec<NativeSfcSetupCallback<'_>>, Refusal> {
        if let Some(requested) = self.requested_vue_version
            && !requested.uses_vue3_behavior()
        {
            return Err(Refusal::UnsupportedVueVersion { requested });
        }
        if self.requested_vapor_mode == Some(true) || self.vapor_mode {
            return Err(Refusal::UnsupportedVaporMode { requested: true });
        }
        if self.type_aware_enabled {
            return Err(Refusal::UnsupportedTypeAwareMode);
        }
        // Disabled precedence stays exact. A catalog name cannot substitute for
        // an actual enabled instance in its original configured registry.
        if let Some(requested) = &self.enabled_rules {
            let mut names: Vec<_> = requested
                .iter()
                .filter(|name| self.is_rule_enabled(name))
                .collect();
            names.sort();
            for name in names {
                if !self.script_rules.contains(&name.as_str()) {
                    return Err(Refusal::UnprovidedRule { rule: name.clone() });
                }
            }
        }
        for rule in self.registry.rules() {
            if self.is_rule_enabled(rule.meta().name) {
                return Err(Refusal::UnprovidedRule {
                    rule: String::new(rule.meta().name),
                });
            }
        }
        for name in self.css_rules.iter().chain(self.musea_rules) {
            if self.is_rule_enabled(name) {
                return Err(Refusal::UnprovidedRule {
                    rule: String::new(name),
                });
            }
        }
        let mut callbacks = Vec::new();
        for &name in self.script_rules {
            if !self.is_rule_enabled(name) {
                continue;
            }
            let missing = || Refusal::UnprovidedRule {
                rule: String::new(name),
            };
            let instance =
                crate::linter::script_rules::native::configured(self, name).ok_or_else(missing)?;
            let rule = instance.as_native_sfc_setup_rule().ok_or_else(missing)?;
            if !instance.runs_on_script_setup() {
                return Err(missing());
            }
            if crate::linter::script_rules::native::requires_invocation_policy(instance) {
                return Err(Refusal::UnprovidedInvocationPolicy {
                    rule: String::new(name),
                });
            }
            callbacks.push(NativeSfcSetupCallback {
                name,
                rule,
                severity: instance.meta().default_severity,
            });
        }
        Ok(callbacks)
    }

    fn native_sfc_template_callbacks(&self) -> Result<Vec<NativeSfcTemplateCallback<'_>>, Refusal> {
        if let Some(requested) = self.requested_vue_version
            && !requested.uses_vue3_behavior()
        {
            return Err(Refusal::UnsupportedVueVersion { requested });
        }
        if self.requested_vapor_mode == Some(true) || self.vapor_mode {
            return Err(Refusal::UnsupportedVaporMode { requested: true });
        }
        if self.type_aware_enabled {
            return Err(Refusal::UnsupportedTypeAwareMode);
        }
        if let Some(requested) = &self.enabled_rules {
            let mut names: Vec<_> = requested
                .iter()
                .filter(|name| self.is_rule_enabled(name))
                .collect();
            names.sort();
            for name in names {
                if !self.registry.has_rule(name) {
                    return Err(Refusal::UnprovidedRule { rule: name.clone() });
                }
            }
        }
        for &name in self
            .script_rules
            .iter()
            .chain(self.css_rules)
            .chain(self.musea_rules)
        {
            if self.is_rule_enabled(name) {
                return Err(Refusal::UnprovidedRule {
                    rule: String::new(name),
                });
            }
        }
        self.registry
            .rules()
            .iter()
            .filter(|rule| self.is_rule_enabled(rule.meta().name))
            .map(|instance| {
                let meta = instance.meta();
                let rule = instance.as_native_sfc_template_rule().ok_or_else(|| {
                    Refusal::UnprovidedRule {
                        rule: String::new(meta.name),
                    }
                })?;
                Ok(NativeSfcTemplateCallback {
                    name: meta.name,
                    rule,
                    severity: meta.default_severity,
                })
            })
            .collect()
    }
}
