//! html/deprecated-element
//!
//! Warn when deprecated or obsolete HTML elements are used.
//! Based on markuplint's `deprecated-element` rule.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <template>
//!   <center>centered text</center>
//!   <font color="red">colored text</font>
//!   <marquee>scrolling text</marquee>
//! </template>
//! ```
//!
//! ### Valid
//! ```vue
//! <template>
//!   <div style="text-align: center">centered text</div>
//!   <span style="color: red">colored text</span>
//! </template>
//! ```

use vize_ast::ElementNode;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::markup::{MarkupContext, MarkupElement, MarkupRule};
use vize_linter_rule::name_patterns::NameMatcher;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};
use vize_shared_lib::config::DeprecatedElementOptions;

use vize_linter_rule::html_helpers::DEPRECATED_ELEMENTS;

static META: RuleMeta = RuleMeta {
    name: "html/deprecated-element",
    description: "Disallow deprecated HTML elements",
    category: RuleCategory::HtmlConformance,
    fixable: false,
    default_severity: Severity::Warning,
};

#[derive(Default)]
/// Implements the `html/deprecated-element` lint rule.
pub struct DeprecatedElement {
    ignores: NameMatcher,
}

#[expect(
    non_upper_case_globals,
    reason = "preserve the public unit-like rule value"
)]
/// The unconfigured rule.
pub const DeprecatedElement: DeprecatedElement = DeprecatedElement {
    ignores: NameMatcher::empty(),
};

impl DeprecatedElement {
    pub fn from_options(options: &DeprecatedElementOptions) -> Self {
        Self {
            ignores: NameMatcher::new(&options.ignores),
        }
    }

    fn reports(&self, element: &MarkupElement<'_>) -> bool {
        let tag = element.tag();
        DEPRECATED_ELEMENTS.contains(&tag)
            && !element.is_component()
            && !self.ignores.matches(tag)
            && !element.has_static_attribute("is")
            && !Self::has_static_is_binding(element)
            && !element.has_directive("is")
    }

    /// `:is` names a dynamic component. A dynamic argument such as `:[is]` does not.
    fn has_static_is_binding(element: &MarkupElement<'_>) -> bool {
        let mut found = false;
        element.walk_directives(&mut |directive| {
            found |= directive.name_eq("bind") && directive.is_static_arg_exact("is");
        });
        found
    }
}

impl MarkupRule for DeprecatedElement {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> vize_linter_rule::markup::MarkupTraversal {
        vize_linter_rule::markup::MarkupTraversal::Elements
    }

    fn enter_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        if self.reports(element) {
            let tag = element.tag();
            let message = ctx
                .lint()
                .t_fmt("html/deprecated-element.message", &[("tag", tag)]);
            let help = ctx.lint().t("html/deprecated-element.help");
            ctx.lint().warn_at_with_help(message, element.range(), help);
        }
    }
}

impl Rule for DeprecatedElement {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        if self.reports(&MarkupElement::new(element)) {
            let tag = element.tag;
            let message = ctx.t_fmt("html/deprecated-element.message", &[("tag", tag)]);
            let help = ctx.t("html/deprecated-element.help");
            ctx.warn_with_help(message, &element.loc, help);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::DeprecatedElement;
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(DeprecatedElement));
        Linter::with_registry(registry)
    }

    #[test]
    fn test_valid_modern_elements() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<div><p>text</p></div>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_component() {
        let linter = create_linter();
        // Component names that happen to match deprecated elements should be skipped
        let result = linter.lint_template(r#"<MyCenter>text</MyCenter>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_invalid_center() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<center>text</center>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_static_is_binding_exempts_but_dynamic_argument_does_not() {
        let linter = create_linter();
        for (source, warnings) in [
            (r#"<center :is="view">text</center>"#, 0),
            (r#"<center v-bind:is="view">text</center>"#, 0),
            (r#"<center :[is]="value">text</center>"#, 1),
        ] {
            let result = linter.lint_template(source, "test.vue");
            assert_eq!(result.warning_count, warnings, "{source}");
        }
    }

    #[test]
    fn test_invalid_font() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<font color="red">text</font>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_marquee() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<marquee>scrolling</marquee>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_big() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<big>large text</big>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_tt() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<tt>monospace</tt>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_strike() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<strike>deleted</strike>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_multiple() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<div><center>text</center><font>text</font></div>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 2);
    }
}
