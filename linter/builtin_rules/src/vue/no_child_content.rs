//! vue/no-child-content
//!
//! Disallow element's child contents which would be overwritten by a directive
//! like `v-html` or `v-text`.
//!
//! When using `v-html` or `v-text`, the child content of the element is ignored
//! by Vue and replaced with the directive's value. Having child content alongside
//! these directives is misleading.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <div v-html="content">child</div>
//! <div v-text="content">child</div>
//! ```
//!
//! ### Valid
//! ```vue
//! <div v-html="content"></div>
//! <div v-text="content"></div>
//! <div>child</div>
//! ```
//!
//! ## Options
//!
//! `additionalDirectives` names further directives, without the `v-` prefix,
//! that overwrite the element's content.

use vize_ast::{ElementNode, PropNode, TemplateChildNode};
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};
use vize_shared_lib::CompactString;

use super::authored_closing;

static META: RuleMeta = RuleMeta {
    name: "vue/no-child-content",
    description: "Disallow child content when using v-html or v-text",
    category: RuleCategory::Essential,
    fixable: false,
    default_severity: Severity::Error,
};

#[derive(Default)]
/// Implements the `vue/no-child-content` lint rule.
pub struct NoChildContent;

/// `vue/no-child-content` with project directives that also overwrite content.
pub struct ConfiguredNoChildContent {
    additional_directives: Vec<CompactString>,
}

impl ConfiguredNoChildContent {
    /// Treat each named directive (without `v-`) like `v-html` and `v-text`.
    pub fn new<'n>(additional_directives: impl IntoIterator<Item = &'n str>) -> Self {
        Self {
            additional_directives: additional_directives
                .into_iter()
                .map(CompactString::from)
                .collect(),
        }
    }
}

impl NoChildContent {
    /// The name of the first directive that overwrites the element's content.
    fn overwriting_directive<'a>(
        element: &ElementNode<'a>,
        is_additional: impl Fn(&str) -> bool,
    ) -> Option<&'a str> {
        element.props.iter().find_map(|prop| match prop {
            PropNode::Directive(dir)
                if matches!(dir.name, "html" | "text") || is_additional(dir.name) =>
            {
                Some(dir.name)
            }
            _ => None,
        })
    }

    /// Generic, so the rule without options compiles to the two fixed names.
    #[inline]
    fn check<'a>(
        ctx: &mut LintContext<'a>,
        element: &ElementNode<'a>,
        is_additional: impl Fn(&str) -> bool,
    ) {
        if let Some(directive_name) = Self::overwriting_directive(element, is_additional)
            && Self::has_child_content(element)
        {
            let loc = authored_closing::find(ctx.source, element.loc.span.end, element.tag)
                .map(|closing| vize_ast::SourceLocation::new(element.loc.span.end, closing.start))
                .unwrap_or_else(|| element.loc.clone());
            ctx.error_with_help(
                ctx.t_fmt(
                    "vue/no-child-content.message",
                    &[("directive", directive_name)],
                ),
                &loc,
                ctx.t("vue/no-child-content.help"),
            );
        }
    }

    fn has_child_content(element: &ElementNode) -> bool {
        for child in &element.children {
            match child {
                TemplateChildNode::Text(text) if !text.content.trim().is_empty() => {
                    return true;
                }
                TemplateChildNode::Element(_)
                | TemplateChildNode::Comment(_)
                | TemplateChildNode::Interpolation(_)
                | TemplateChildNode::If(_)
                | TemplateChildNode::For(_) => {
                    return true;
                }
                _ => {}
            }
        }
        false
    }
}

impl Rule for NoChildContent {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> vize_linter_rule::rule::RuleHooks {
        vize_linter_rule::rule::RuleHooks::ELEMENT
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        Self::check(ctx, element, |_| false);
    }
}

impl Rule for ConfiguredNoChildContent {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> vize_linter_rule::rule::RuleHooks {
        vize_linter_rule::rule::RuleHooks::ELEMENT
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        NoChildContent::check(ctx, element, |name| {
            self.additional_directives
                .iter()
                .any(|directive| directive == name)
        });
    }
}

#[cfg(test)]
mod tests {
    use super::NoChildContent;
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(NoChildContent));
        Linter::with_registry(registry)
    }

    #[test]
    fn test_valid_v_html_no_children() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<div v-html="content"></div>"#, "test.vue");
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_valid_v_text_no_children() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<div v-text="content"></div>"#, "test.vue");
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_valid_no_directive() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<div>child content</div>"#, "test.vue");
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_invalid_v_html_with_text() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<div v-html="content">child</div>"#, "test.vue");
        assert_eq!(result.error_count, 1);
    }

    #[test]
    fn test_invalid_v_text_with_text() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<div v-text="content">child</div>"#, "test.vue");
        assert_eq!(result.error_count, 1);
    }

    #[test]
    fn test_invalid_v_html_with_element() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<div v-html="content"><span>child</span></div>"#,
            "test.vue",
        );
        assert_eq!(result.error_count, 1);
    }

    #[test]
    fn test_valid_v_html_whitespace_only() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<div v-html="content">   </div>"#, "test.vue");
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn reports_only_the_authored_child_content() {
        let source = "<div v-html=\"content\">\n  <span>child</span>\n</div>";
        let result = create_linter().lint_template(source, "test.vue");
        assert_eq!(result.error_count, 1);
        let diagnostic = &result.diagnostics[0];
        assert_eq!(
            &source[diagnostic.start as usize..diagnostic.end as usize],
            "\n  <span>child</span>\n"
        );
    }
}
