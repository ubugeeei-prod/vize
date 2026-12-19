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

use crate::context::LintContext;
use crate::diagnostic::Severity;
use crate::markup::{MarkupContext, MarkupElement, MarkupRule};
use crate::rule::{Rule, RuleCategory, RuleMeta};
use crate::rules::name_patterns::NameMatcher;
use vize_l0::config::DeprecatedElementOptions;
use vize_relief::ElementNode;

use super::helpers::DEPRECATED_ELEMENTS;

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
    pub(crate) fn from_options(options: &DeprecatedElementOptions) -> Self {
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
            && !element.has_bound_attribute("is")
            && !element.has_directive("is")
    }
}

impl MarkupRule for DeprecatedElement {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> crate::markup::MarkupTraversal {
        crate::markup::MarkupTraversal::Elements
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
    use crate::linter::Linter;
    use crate::rule::RuleRegistry;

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
