//! vue/a11y-img-alt
//!
//! Require alt attribute on <img> elements for accessibility.
//!
//! Images must have an alt attribute for screen readers and when images
//! fail to load. Decorative images should have an empty alt attribute.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <img src="/photo.jpg" />
//! <img :src="photo" />
//! ```
//!
//! ### Valid
//! ```vue
//! <!-- Informative image -->
//! <img src="/photo.jpg" alt="Team photo from company retreat" />
//!
//! <!-- Decorative image (empty alt) -->
//! <img src="/decoration.svg" alt="" />
//!
//! <!-- Dynamic alt -->
//! <img :src="photo" :alt="photoDescription" />
//! ```

use vize_ast::ElementNode;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::markup::{
    MarkupBindingKind, MarkupContext, MarkupElement, MarkupRule, MarkupTraversal,
};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "vue/a11y-img-alt",
    description: "Require alt attribute on images for accessibility",
    category: RuleCategory::Recommended,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Require alt attribute on images
#[derive(Default)]
pub struct A11yImgAlt;

fn check(ctx: &mut LintContext<'_>, element: &MarkupElement<'_>) {
    if !element.is_unqualified_tag_exact("img") {
        return;
    }

    // A static `alt` or any `alt` bind, dynamic or not.
    let mut has_alt = false;
    element.walk_bindings(&mut |binding| {
        has_alt |= matches!(
            binding.kind(),
            MarkupBindingKind::Attribute | MarkupBindingKind::Bind
        ) && binding.is_unqualified_arg_exact("alt");
    });

    if !has_alt {
        let message = ctx.t("vue/a11y-img-alt.message").into_owned();
        let help = ctx.t("vue/a11y-img-alt.help").into_owned();
        ctx.warn_at_with_help(message, element.range(), help);
    }
}

impl MarkupRule for A11yImgAlt {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::Elements
    }

    fn enter_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        check(ctx.lint(), element);
    }
}

impl Rule for A11yImgAlt {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        check(ctx, &MarkupElement::new(element));
    }
}

#[cfg(test)]
mod tests {
    use super::A11yImgAlt;
    use vize_i18n::Locale;
    use vize_linter::LintPreset;
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;
    use vize_linter_rule::diagnostic::HelpLevel;

    const RULE: &str = "vue/a11y-img-alt";

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(A11yImgAlt));
        Linter::with_registry(registry)
    }

    #[test]
    fn opt_in_registry_owns_legacy_rule_and_default_presets_do_not() {
        assert!(RuleRegistry::with_opt_in_rules().has_rule(RULE));
        assert!(!RuleRegistry::with_preset(LintPreset::HappyPath).has_rule(RULE));
        assert!(!RuleRegistry::with_preset(LintPreset::Ecosystem).has_rule(RULE));
        assert!(!RuleRegistry::with_preset(LintPreset::Opinionated).has_rule(RULE));
    }

    #[test]
    fn explicit_enablement_runs_legacy_rule() {
        let result = Linter::new()
            .with_enabled_rules(Some(vec![RULE.into()]))
            .lint_template(r#"<img src="/photo.jpg" />"#, "test.vue");

        assert_eq!(result.warning_count, 1);
        assert_eq!(result.diagnostics[0].rule_name, RULE);
    }

    #[test]
    fn test_valid_with_alt() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<img src="/photo.jpg" alt="Photo" />"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_with_empty_alt() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<img src="/decoration.svg" alt="" />"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_with_dynamic_alt() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<img :src="photo" :alt="photoAlt" />"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_invalid_no_alt() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<img src="/photo.jpg" />"#, "test.vue");
        assert_eq!(result.warning_count, 1);
        insta::assert_debug_snapshot!(result.diagnostics);
    }

    #[test]
    fn locale_and_help_level_apply_to_legacy_template_diagnostics() {
        let result = create_linter()
            .with_locale(Locale::Ja)
            .with_help_level(HelpLevel::None)
            .lint_template(r#"<img src="/photo.jpg" />"#, "test.vue");
        assert_eq!(
            result.diagnostics[0].message,
            "<img>要素にはアクセシビリティのためにalt属性が必要です"
        );
        assert!(result.diagnostics[0].help.is_none());
    }
}
