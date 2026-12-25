//! vue/require-scoped-style
//!
//! Require a `scoped` or `module` attribute on `<style>` tags.
//!
//! Scoped styles prevent CSS from leaking to other components and
//! make component styles more maintainable.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <style>
//! .button { color: red; }
//! </style>
//!
//! <style lang="scss">
//! .container { padding: 20px; }
//! </style>
//! ```
//!
//! ### Valid
//! ```vue
//! <style scoped>
//! .button { color: red; }
//! </style>
//!
//! <style scoped lang="scss">
//! .container { padding: 20px; }
//! </style>
//!
//! <!-- module styles are also fine -->
//! <style module>
//! .button { color: red; }
//! </style>
//! ```
//!
//! ## Exceptions
//!
//! - Global styles in App.vue or layout components may need unscoped styles
//! - CSS reset or normalize styles
//! - Deep selectors that need to affect child components

use vize_compiler_sfc::{SfcParseOptions, parse_sfc};
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::{LintDiagnostic, Severity};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};
use vize_shared_lib::profile;

static META: RuleMeta = RuleMeta {
    name: "vue/require-scoped-style",
    description: "Require scoped attribute on style tags",
    category: RuleCategory::Recommended,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Require scoped style rule
#[derive(Default)]
pub struct RequireScopedStyle;

impl Rule for RequireScopedStyle {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> vize_linter_rule::rule::RuleHooks {
        vize_linter_rule::rule::RuleHooks::NONE
    }

    fn run_on_sfc<'a>(&self, ctx: &mut LintContext<'a>) {
        let owned_descriptor;
        let descriptor = if let Some(descriptor) = ctx.sfc_descriptor() {
            descriptor
        } else {
            owned_descriptor = match profile!(
                "patina.rule.require_scoped_style.parse_sfc",
                parse_sfc(
                    ctx.source,
                    SfcParseOptions {
                        filename: ctx.filename.into(),
                        ..Default::default()
                    },
                )
            ) {
                Ok(descriptor) => descriptor,
                Err(_) => return,
            };
            &owned_descriptor
        };

        // App/layout files are common exceptions for global styles.
        let filename = ctx.filename;
        let is_exception = filename.ends_with("App.vue")
            || filename.contains("layout")
            || filename.contains("Layout");
        if is_exception {
            return;
        }

        let unscoped_style_ranges = descriptor
            .styles
            .iter()
            .filter(|style| !style.scoped && style.module.is_none())
            .map(|style| (style.loc.tag_start as u32, style.loc.start as u32))
            .collect::<Vec<_>>();

        for (start, end) in unscoped_style_ranges {
            let message = ctx.t("vue/require-scoped-style.message").into_owned();
            let help = ctx.t("vue/require-scoped-style.help").into_owned();
            ctx.report(LintDiagnostic::warn(META.name, message, start, end).with_help(help));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::RequireScopedStyle;
    use vize_i18n::Locale;
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;
    use vize_linter_rule::diagnostic::HelpLevel;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(RequireScopedStyle));
        Linter::with_registry(registry)
    }

    #[test]
    fn test_invalid_unscoped_style() {
        let linter = create_linter();
        let result = linter.lint_sfc(
            r#"<template><div>Hello</div></template>
<style>
.button { color: red; }
</style>
"#,
            "Component.vue",
        );
        assert_eq!(result.warning_count, 1);
        assert_eq!(result.diagnostics[0].rule_name, "vue/require-scoped-style");
    }

    #[test]
    fn locale_and_help_level_apply_to_sfc_document_diagnostics() {
        let result = create_linter()
            .with_locale(Locale::Ja)
            .with_help_level(HelpLevel::None)
            .lint_sfc(
                "<template><div /></template><style>.x { color: red }</style>",
                "Card.vue",
            );
        assert_eq!(result.warning_count, 1);
        assert_eq!(
            result.diagnostics[0].message,
            "CSSの漏れを防ぐため、styleブロックにはscoped属性またはmodule属性が必要です"
        );
        assert!(result.diagnostics[0].help.is_none());
    }

    #[test]
    fn localized_diagnostics_describe_both_accepted_style_attributes() {
        for (locale, message, help) in [
            (
                Locale::En,
                "Style blocks should use `scoped` or `module` attribute to prevent CSS leaking",
                "Add `scoped` or `module` to the style block: `<style scoped>` or `<style module>`",
            ),
            (
                Locale::Ja,
                "CSSの漏れを防ぐため、styleブロックにはscoped属性またはmodule属性が必要です",
                "styleブロックにscoped属性またはmodule属性を追加してください: `<style scoped>` または `<style module>`",
            ),
            (
                Locale::Zh,
                "style块应使用scoped或module属性以防止样式泄漏",
                "向style块添加scoped或module属性：`<style scoped>` 或 `<style module>`",
            ),
        ] {
            let result = create_linter().with_locale(locale).lint_sfc(
                "<template><div /></template><style>.x { color: red }</style>",
                "Card.vue",
            );
            assert_eq!(result.warning_count, 1);
            assert_eq!(result.diagnostics[0].message, message);
            assert_eq!(result.diagnostics[0].help.as_deref(), Some(help));
        }
    }

    #[test]
    fn test_valid_scoped_style() {
        let linter = create_linter();
        let result = linter.lint_sfc(
            r#"<template><div>Hello</div></template>
<style scoped>
.button { color: red; }
</style>
"#,
            "Component.vue",
        );
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_module_style() {
        let linter = create_linter();
        let result = linter.lint_sfc(
            r#"<template><div>Hello</div></template>
<style module>
.button { color: red; }
</style>
"#,
            "Component.vue",
        );
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_app_vue_is_exception() {
        let linter = create_linter();
        let result = linter.lint_sfc(
            r#"<template><div>Hello</div></template>
<style>
body { margin: 0; }
</style>
"#,
            "App.vue",
        );
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_ignores_style_string_literals() {
        let linter = create_linter();
        let result = linter.lint_sfc(
            r#"<script setup lang="ts">
const ssrStyles = computed(() => `<style>${styles}</style>`);
</script>

<template><div>Hello</div></template>
"#,
            "Component.vue",
        );
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_reports_real_style_block_once_with_style_string_literal() {
        let linter = create_linter();
        let result = linter.lint_sfc(
            r#"<script setup lang="ts">
const ssrStyles = computed(() => `<style>${styles}</style>`);
</script>

<template><div>Hello</div></template>
<style>
.button { color: red; }
</style>
"#,
            "Component.vue",
        );
        assert_eq!(result.warning_count, 1);
        assert_eq!(result.diagnostics[0].rule_name, "vue/require-scoped-style");
    }
}
