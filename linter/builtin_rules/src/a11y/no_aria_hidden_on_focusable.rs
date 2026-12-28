//! a11y/no-aria-hidden-on-focusable
//!
//! Disallow `aria-hidden="true"` on focusable elements.
//!
//! Using `aria-hidden="true"` on a focusable element hides it from
//! assistive technologies while it remains focusable by keyboard,
//! creating a confusing experience for screen reader users.
//!
//! Based on eslint-plugin-vuejs-accessibility no-aria-hidden-on-focusable rule.

use vize_ast::ElementNode;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::{HelpLevel, Severity};
use vize_linter_rule::markup::{MarkupContext, MarkupElement, MarkupRule};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

use vize_linter_rule::a11y_markup;

static META: RuleMeta = RuleMeta {
    name: "a11y/no-aria-hidden-on-focusable",
    description: "Disallow aria-hidden=\"true\" on focusable elements",
    category: RuleCategory::Accessibility,
    fixable: false,
    default_severity: Severity::Error,
};

/// Disallow aria-hidden="true" on focusable elements
#[derive(Default)]
pub struct NoAriaHiddenOnFocusable;

impl NoAriaHiddenOnFocusable {
    fn is_hidden_element(element: &MarkupElement<'_>) -> bool {
        !element.is_component()
            && a11y_markup::get_static_markup_attribute_value(element, "aria-hidden")
                == Some("true")
    }

    fn check_hidden_element(ctx: &mut LintContext<'_>, element: &MarkupElement<'_>, inert: bool) {
        if inert
            || a11y_markup::has_static_hidden(element)
            || a11y_markup::is_statically_non_focusable(element)
            || !a11y_markup::is_focusable_markup_element(element)
        {
            return;
        }

        let full_help = ctx.t("a11y/no-aria-hidden-on-focusable.help");
        let help =
            if a11y_markup::get_static_markup_attribute_value(element, "tabindex") == Some("-1") {
                HelpLevel::Full.process(&full_help)
            } else {
                HelpLevel::Short.process(&full_help)
            };
        ctx.error_at_with_help(
            ctx.t("a11y/no-aria-hidden-on-focusable.message"),
            element.range(),
            help.unwrap_or_default(),
        );
    }
}

impl MarkupRule for NoAriaHiddenOnFocusable {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> vize_linter_rule::markup::MarkupTraversal {
        vize_linter_rule::markup::MarkupTraversal::Elements
    }

    fn enter_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        if !Self::is_hidden_element(element) {
            return;
        }
        let mut inert = a11y_markup::has_static_inert(element);
        if !inert && !a11y_markup::blocks_inert_inheritance(element) {
            for ancestor in ctx.ancestor_elements().rev() {
                if a11y_markup::has_static_inert(&ancestor) {
                    inert = true;
                    break;
                }
                if a11y_markup::blocks_inert_inheritance(&ancestor) {
                    break;
                }
            }
        }
        Self::check_hidden_element(ctx.lint(), element, inert);
    }
}

impl Rule for NoAriaHiddenOnFocusable {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        let element = MarkupElement::new(element);
        if !Self::is_hidden_element(&element) {
            return;
        }
        let inert = ctx.aria_hidden_inert || a11y_markup::has_static_inert(&element);
        Self::check_hidden_element(ctx, &element, inert);
    }
}

#[cfg(test)]
mod tests {
    use super::NoAriaHiddenOnFocusable;
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(NoAriaHiddenOnFocusable));
        Linter::with_registry(registry)
    }

    #[test]
    fn test_valid_aria_hidden_on_non_focusable() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<div aria-hidden="true"></div>"#, "test.vue");
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_valid_aria_hidden_on_anchor_without_href() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<a aria-hidden="true">decorative</a>"#, "test.vue");
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_invalid_aria_hidden_on_anchor_with_href() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<a href="/" aria-hidden="true">Home</a>"#, "test.vue");
        assert_eq!(result.error_count, 1);
    }

    #[test]
    fn test_invalid_aria_hidden_on_anchor_with_bound_href() {
        let linter = create_linter();
        let result =
            linter.lint_template(r#"<a :href="url" aria-hidden="true">Home</a>"#, "test.vue");
        assert_eq!(result.error_count, 1);
    }

    #[test]
    fn test_valid_aria_hidden_on_anchor_with_dynamic_href_argument() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<a :[href]="url" aria-hidden="true">Home</a>"#,
            "test.vue",
        );
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_invalid_aria_hidden_on_button() {
        let linter = create_linter();
        let result =
            linter.lint_template(r#"<button aria-hidden="true">Click</button>"#, "test.vue");
        assert_eq!(result.error_count, 1);
    }

    #[test]
    fn test_invalid_aria_hidden_on_input_with_tabindex_minus_one() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<input class="sizer" readonly tabindex="-1" aria-hidden="true" />"#,
            "test.vue",
        );
        assert_eq!(result.error_count, 1);
    }

    #[test]
    fn test_valid_aria_hidden_false_on_button() {
        let linter = create_linter();
        let result =
            linter.lint_template(r#"<button aria-hidden="false">Click</button>"#, "test.vue");
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn statically_hidden_elements_are_not_focusable() {
        let linter = create_linter();
        for template in [
            r#"<input aria-hidden="true" hidden />"#,
            r#"<input aria-hidden="true" hidden="" />"#,
            r#"<button aria-hidden="true" hidden="hidden">Hidden</button>"#,
            r#"<a href="/" aria-hidden="true" hidden="HIDDEN">Hidden</a>"#,
            r#"<div tabindex="0" aria-hidden="true" hidden />"#,
        ] {
            let result = linter.lint_template(template, "test.vue");
            assert_eq!(result.error_count, 0, "{template}");
        }
    }

    #[test]
    fn potentially_revealed_elements_remain_checked() {
        let linter = create_linter();
        for template in [
            r#"<input aria-hidden="true" />"#,
            r#"<input aria-hidden="true" hidden="until-found" />"#,
            r#"<input aria-hidden="true" :hidden="hidden" />"#,
            r#"<input aria-hidden="true" hidden :hidden="hidden" />"#,
            r#"<input aria-hidden="true" hidden v-bind="attrs" />"#,
        ] {
            let result = linter.lint_template(template, "test.vue");
            assert_eq!(result.error_count, 1, "{template}");
        }
    }

    #[test]
    fn contenteditable_without_a_value_is_focusable() {
        let linter = create_linter();
        for (template, expected) in [
            (r#"<div aria-hidden="true" contenteditable>a</div>"#, 1),
            (r#"<div aria-hidden="true" contenteditable="">a</div>"#, 1),
            (
                r#"<div aria-hidden="true" contenteditable="false">a</div>"#,
                0,
            ),
            (r#"<div aria-hidden="true">a</div>"#, 0),
        ] {
            let source = vize_shared_lib::cstr!("<template>{template}</template>");
            let result = linter.lint_sfc(&source, "test.vue");
            assert_eq!(result.error_count, expected, "{template}");
        }
    }
}
