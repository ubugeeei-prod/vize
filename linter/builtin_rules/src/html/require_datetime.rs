//! html/require-datetime
//!
//! Require `datetime` attribute on `<time>` element when its text content
//! is not a valid datetime string.
//! Based on markuplint's `require-datetime` rule.
//!
//! Text that is only known at runtime is not checked: an interpolation, a
//! `v-text` or `v-html`, a slot or a component. A nested HTML element is, since
//! the standard allows only text in a `<time>` without `datetime`.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <template>
//!   <time>last Tuesday</time>
//!   <time>Christmas</time>
//! </template>
//! ```
//!
//! ### Valid
//! ```vue
//! <template>
//!   <time datetime="2024-12-25">Christmas</time>
//!   <time>2024-12-25</time>
//! </template>
//! ```

use vize_ast::ElementNode;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::markup::{
    MarkupBindingKind, MarkupContext, MarkupElement, MarkupElementKind, MarkupNode, MarkupRule,
};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

use vize_linter_rule::html_helpers::is_valid_datetime;
use vize_shared_lib::String;

static META: RuleMeta = RuleMeta {
    name: "html/require-datetime",
    description: "Require datetime attribute on <time> element",
    category: RuleCategory::HtmlConformance,
    fixable: false,
    default_severity: Severity::Warning,
};

#[derive(Default)]
/// Implements the `html/require-datetime` lint rule.
pub struct RequireDatetime;

impl RequireDatetime {
    fn check_element(ctx: &mut LintContext<'_>, element: &MarkupElement<'_>) {
        if !element.is_unqualified_tag_exact("time") {
            return;
        }

        if Self::has_datetime_binding(element) || Self::has_content_directive(element) {
            return;
        }

        let mut text_content = String::default();
        let only_text = !Self::has_html_descendant(element);
        if Self::collect_text(element, only_text, &mut text_content) {
            return;
        }

        if !is_valid_datetime(&text_content) {
            let message = ctx.t("html/require-datetime.message");
            let help = ctx.t("html/require-datetime.help");
            ctx.warn_at_with_help(message, element.range(), help);
        }
    }

    /// Whether `element` renders an HTML element of its own template.
    fn has_html_descendant(element: &MarkupElement<'_>) -> bool {
        let mut found = false;
        element.walk_children(&mut |child| {
            if let MarkupNode::Element(child) = child {
                found |= match child.kind() {
                    MarkupElementKind::Element => true,
                    MarkupElementKind::Template => Self::has_html_descendant(&child),
                    MarkupElementKind::Component | MarkupElementKind::Slot => false,
                };
            }
        });
        found
    }

    /// Append the static text of `element`. Returns whether some of it is dynamic.
    ///
    /// Slots, components and templates only count when `only_text` is set.
    fn collect_text(
        element: &MarkupElement<'_>,
        only_text: bool,
        text_content: &mut String,
    ) -> bool {
        let mut is_dynamic = false;
        element.walk_children(&mut |child| match child {
            MarkupNode::Text(text) => text_content.push_str(text.content()),
            MarkupNode::Interpolation(_) => is_dynamic = true,
            MarkupNode::Element(child) if only_text => match child.kind() {
                MarkupElementKind::Component | MarkupElementKind::Slot => is_dynamic = true,
                MarkupElementKind::Template => {
                    is_dynamic |= Self::collect_text(&child, only_text, text_content);
                }
                _ => {}
            },
            _ => {}
        });
        is_dynamic
    }

    /// Whether a directive replaces the content of `element`.
    fn has_content_directive(element: &MarkupElement<'_>) -> bool {
        let mut found = false;
        element.walk_directives(&mut |directive| {
            found |= match directive.name() {
                "text" | "html" => true,
                // `.attr` writes an attribute, which leaves the content alone.
                "bind" => {
                    (directive.is_static_arg_exact("textContent")
                        || directive.is_static_arg_exact("innerHTML"))
                        && !directive.has_modifier("attr")
                }
                _ => false,
            };
        });
        found
    }

    fn has_datetime_binding(element: &MarkupElement<'_>) -> bool {
        let mut has_datetime = false;
        element.walk_bindings_named("datetime", &mut |binding| {
            if has_datetime {
                return;
            }

            if matches!(
                binding.kind(),
                MarkupBindingKind::Attribute | MarkupBindingKind::Bind
            ) && binding.is_unqualified_arg_exact("datetime")
            {
                has_datetime = true;
            }
        });
        has_datetime
    }
}

impl MarkupRule for RequireDatetime {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> vize_linter_rule::markup::MarkupTraversal {
        vize_linter_rule::markup::MarkupTraversal::Elements
    }

    fn enter_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        Self::check_element(ctx.lint(), element);
    }
}

impl Rule for RequireDatetime {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    fn jsx_needs_lowering(&self) -> bool {
        true
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        Self::check_element(ctx, &MarkupElement::new(element));
    }
}

#[cfg(test)]
mod tests {
    use super::RequireDatetime;
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(RequireDatetime));
        Linter::with_registry(registry)
    }

    #[test]
    fn test_valid_with_datetime_attr() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<time datetime="2024-12-25">Christmas</time>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_with_dynamic_datetime() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<time :datetime="date">some text</time>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn only_static_text_and_nested_elements_are_reported() {
        let source = include_str!(
            "../../../../tests/_fixtures/differential/linter/require-datetime-dynamic-text/Case.vue.txt"
        );
        let result = create_linter().lint_sfc(source, "Case.vue");
        let reported: Vec<&str> = result
            .diagnostics
            .iter()
            .filter_map(|diagnostic| source.get(diagnostic.start as usize..))
            .filter_map(|element| element.lines().next())
            .collect();
        assert_eq!(
            reported,
            [
                r#"<time><template v-if="date">Christmas</template></time>"#,
                r#"<time><span>{{ date }}</span></time>"#,
                r#"<time :title="date">Tuesday</time>"#,
                r#"<time :textContent.attr="date">Tuesday</time>"#,
                r#"<time><slot /><span>{{ date }}</span></time>"#,
                r#"<time><template v-if="date">2024-12-25<span /></template></time>"#,
                r#"<time><template v-if="date"><b>{{ date }}</b></template><FormattedDate /></time>"#,
            ]
        );
    }

    #[test]
    fn test_valid_iso_date_content() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<time>2024-12-25</time>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_iso_datetime_content() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<time>2024-12-25T10:30</time>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_dynamic_interpolation() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<time>{{ formattedDate }}</time>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_invalid_text_content() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<time>last Tuesday</time>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_human_readable() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<time>Christmas Day</time>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_valid_duration() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<time>PT1H30M</time>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn accepts_a_duration_without_the_p_prefix() {
        let linter = create_linter();
        for (text, expected) in [
            ("4h 18m 3s", 0),
            ("4H18M", 0),
            ("3s 4h", 0),
            ("1w 2d", 0),
            ("3.5s", 0),
            ("4 h 18 m", 0),
            ("3.5h", 1),
            ("3.s", 1),
            ("3.1234s", 1),
            ("4h 4h", 1),
            ("4 hours", 1),
            ("h", 1),
            ("4h 18", 1),
            ("1 2h", 1),
            ("3. 5s", 1),
            ("3 .5s", 1),
        ] {
            let source = vize_shared_lib::cstr!("<template><time>{text}</time></template>");
            let result = linter.lint_sfc(&source, "test.vue");
            assert_eq!(result.warning_count, expected, "{text}");
        }
    }
}
