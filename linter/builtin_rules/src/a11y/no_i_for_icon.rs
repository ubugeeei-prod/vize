//! a11y/no-i-for-icon
//!
//! Warn against using `<i>` element with icon framework CSS classes.
//!
//! The `<i>` element represents italic text in HTML semantics.
//! Using it for icons (e.g., Font Awesome, Material Icons) is a misuse
//! of HTML semantics and creates accessibility issues.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <template>
//!   <i class="fas fa-home"></i>
//!   <i class="material-icons">home</i>
//!   <i class="bi bi-heart"></i>
//! </template>
//! ```
//!
//! ### Valid
//! ```vue
//! <template>
//!   <span class="fas fa-home" aria-hidden="true"></span>
//!   <i>italic text</i>
//! </template>
//! ```

use vize_ast::ElementNode;
use vize_linter_rule::a11y_helpers::get_static_attribute_value;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::markup::{MarkupBindingKind, MarkupContext, MarkupElement, MarkupRule};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "a11y/no-i-for-icon",
    description: "Disallow using <i> element for icons",
    category: RuleCategory::Accessibility,
    fixable: false,
    default_severity: Severity::Warning,
};

#[derive(Default)]
/// Implements the `a11y/no-i-for-icon` lint rule.
pub struct NoIForIcon;

impl NoIForIcon {
    fn first_static_class_value<'a>(element: &MarkupElement<'a>) -> Option<&'a str> {
        let mut found_class = false;
        let mut class_value = None;
        element.walk_bindings(&mut |binding| {
            if !found_class
                && binding.kind() == MarkupBindingKind::Attribute
                && binding.is_unqualified_arg_exact("class")
            {
                found_class = true;
                class_value = binding.static_value();
            }
        });
        class_value
    }
}

/// Check if a CSS class token indicates an icon framework usage
fn is_icon_class(class: &str) -> bool {
    // Font Awesome: fa, fas, far, fab, fal, fad, fa-*
    if class == "fa"
        || class == "fas"
        || class == "far"
        || class == "fab"
        || class == "fal"
        || class == "fad"
    {
        return true;
    }
    if class.starts_with("fa-") {
        return true;
    }

    // Material Icons: material-icons, material-symbols-*
    if class == "material-icons"
        || class.starts_with("material-symbols-")
        || class.starts_with("material-icons-")
    {
        return true;
    }

    // Bootstrap Icons: bi, bi-*
    if class == "bi" || class.starts_with("bi-") {
        return true;
    }

    // Material Design Icons (@mdi/font) and Remix Icon.
    if class == "mdi" || class.starts_with("mdi-") || class.starts_with("ri-") {
        return true;
    }

    // Iconify
    if class == "iconify" {
        return true;
    }

    // Generic: class name contains "icon"
    if class.contains("icon") {
        return true;
    }

    false
}

/// Markup-IR entry point for `a11y/no-i-for-icon`.
///
/// Mirrors the legacy template visitor exactly: only an unqualified lowercase
/// `<i>` tag with the first static, unqualified `class` attribute containing an
/// icon-looking token is reported. Dynamic `:class`/`class={...}`,
/// `className`, and JSX member or namespaced tags stay outside this rule.
impl MarkupRule for NoIForIcon {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> vize_linter_rule::markup::MarkupTraversal {
        vize_linter_rule::markup::MarkupTraversal::Elements
    }

    fn enter_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        if !element.is_unqualified_tag_exact("i") {
            return;
        }

        let Some(class_value) = Self::first_static_class_value(element) else {
            return;
        };

        let has_icon_class = class_value.split_whitespace().any(is_icon_class);
        if !has_icon_class {
            return;
        }

        let message = ctx.lint().t("a11y/no-i-for-icon.message");
        let help = ctx.lint().t("a11y/no-i-for-icon.help");
        ctx.lint().warn_at_with_help(message, element.range(), help);
    }
}

impl Rule for NoIForIcon {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        if element.tag != "i" {
            return;
        }

        // Only check static class attribute; dynamic :class is not analyzable
        let Some(class_value) = get_static_attribute_value(element, "class") else {
            return;
        };

        let has_icon_class = class_value.split_whitespace().any(is_icon_class);
        if !has_icon_class {
            return;
        }

        let message = ctx.t("a11y/no-i-for-icon.message");
        let help = ctx.t("a11y/no-i-for-icon.help");
        ctx.warn_with_help(message, &element.loc, help);
    }
}

#[cfg(test)]
mod tests {
    use super::{NoIForIcon, is_icon_class};
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(NoIForIcon));
        Linter::with_registry(registry)
    }

    // ===== Valid cases =====

    #[test]
    fn test_valid_i_with_no_class() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<i>italic text</i>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_i_with_non_icon_class() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<i class="emphasis">text</i>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_span_with_icon_class() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<span class="fas fa-home" aria-hidden="true"></span>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_i_with_dynamic_class() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<i :class="iconClass"></i>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_i_with_bound_literal_class() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<i :class="'fas fa-home'"></i>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_case_mismatched_i_or_class() {
        let linter = create_linter();
        let uppercase_tag = linter.lint_template(r#"<I class="fas fa-home"></I>"#, "test.vue");
        assert_eq!(uppercase_tag.warning_count, 0);

        let uppercase_class = linter.lint_template(r#"<i Class="fas fa-home"></i>"#, "test.vue");
        assert_eq!(uppercase_class.warning_count, 0);
    }

    #[test]
    fn test_valid_uses_first_static_class_only() {
        let linter = create_linter();
        let result = linter.lint_template_rules_only(
            r#"<i class="emphasis" class="fas fa-home"></i>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 0);
    }

    // ===== Invalid cases =====

    #[test]
    fn test_invalid_font_awesome_fas() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<i class="fas fa-home"></i>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_font_awesome_fa() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<i class="fa fa-star"></i>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_font_awesome_far() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<i class="far fa-bell"></i>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_material_icons() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<i class="material-icons">home</i>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_material_symbols() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<i class="material-symbols-outlined">home</i>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_bootstrap_icons() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<i class="bi bi-heart"></i>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_iconify() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<i class="iconify" data-icon="mdi:home"></i>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_generic_icon_class() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<i class="my-icon"></i>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_is_icon_class_unit() {
        assert!(is_icon_class("fa"));
        assert!(is_icon_class("fas"));
        assert!(is_icon_class("far"));
        assert!(is_icon_class("fab"));
        assert!(is_icon_class("fal"));
        assert!(is_icon_class("fad"));
        assert!(is_icon_class("fa-home"));
        assert!(is_icon_class("material-icons"));
        assert!(is_icon_class("material-symbols-outlined"));
        assert!(is_icon_class("bi"));
        assert!(is_icon_class("bi-heart"));
        assert!(is_icon_class("mdi"));
        assert!(is_icon_class("mdi-close"));
        assert!(is_icon_class("ri-home-line"));
        assert!(is_icon_class("iconify"));
        assert!(is_icon_class("my-icon"));
        assert!(!is_icon_class("emphasis"));
        assert!(!is_icon_class("bold"));
        assert!(!is_icon_class("text-red"));
        assert!(!is_icon_class("mdiary"));
        assert!(!is_icon_class("rich"));
        assert!(!is_icon_class("ri"));
        assert!(!is_icon_class("MDI"));
    }

    #[test]
    fn original_icon_framework_sfc_preserves_all_diagnostics_and_adds_missing_icons() {
        let source = include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/linter/mdi-remix-icons-10928/Icons.vue.txt"
        ));
        let expected: serde_json::Value = serde_json::from_str(include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/linter/mdi-remix-icons-10928/expected.json"
        )))
        .unwrap();
        let result = create_linter().lint_sfc(source, "Icons.vue");
        let diagnostics = result
            .diagnostics
            .iter()
            .map(|diagnostic| {
                let labels = diagnostic
                    .labels
                    .iter()
                    .map(|label| {
                        serde_json::json!({
                            "message": label.message.as_str(), "start": label.start, "end": label.end,
                        })
                    })
                    .collect::<Vec<_>>();
                serde_json::json!({
                    "rule_name": diagnostic.rule_name, "severity": diagnostic.severity,
                    "message": diagnostic.message.as_str(), "start": diagnostic.start, "end": diagnostic.end,
                    "help": diagnostic.help.as_ref().map(|help| help.as_str()), "labels": labels, "fix": diagnostic.fix,
                })
            })
            .collect::<Vec<_>>();
        assert_eq!(
            serde_json::json!({
                "filename": result.filename.as_str(), "error_count": result.error_count,
                "warning_count": result.warning_count, "diagnostics": diagnostics,
            }),
            expected
        );
    }
}
