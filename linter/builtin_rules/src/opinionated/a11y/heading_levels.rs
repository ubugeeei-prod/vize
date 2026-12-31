//! a11y/heading-levels
//!
//! Detect heading level skipping (e.g., jumping from `<h1>` to `<h3>`).
//! Skipping heading levels can confuse screen reader users who navigate
//! by headings. Based on markuplint's `heading-levels` rule.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <template>
//!   <h1>Title</h1>
//!   <h3>Subsection</h3>
//! </template>
//! ```
//!
//! ### Valid
//! ```vue
//! <template>
//!   <h1>Title</h1>
//!   <h2>Section</h2>
//!   <h3>Subsection</h3>
//! </template>
//! ```

use vize_ast::RootNode;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::{LintDiagnostic, Severity};
use vize_linter_rule::ir::{ByteRange, TemplateSyntax};
use vize_linter_rule::markup::{
    MarkupBranch, MarkupContext, MarkupDocument, MarkupElement, MarkupRule, MarkupTraversal,
};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};
use vize_shared_lib::cstr;

static META: RuleMeta = RuleMeta {
    name: "a11y/heading-levels",
    description: "Disallow skipping heading levels",
    category: RuleCategory::Accessibility,
    fixable: false,
    default_severity: Severity::Warning,
};

#[derive(Default)]
/// Implements the `opinionated/a11y/heading-levels` lint rule.
pub struct HeadingLevels;

struct HeadingInfo {
    level: u8,
    range: ByteRange,
    branches: Vec<MarkupBranch>,
}

fn heading_level(element: &MarkupElement<'_>) -> Option<u8> {
    if element.is_unqualified_tag_exact("h1") {
        Some(1)
    } else if element.is_unqualified_tag_exact("h2") {
        Some(2)
    } else if element.is_unqualified_tag_exact("h3") {
        Some(3)
    } else if element.is_unqualified_tag_exact("h4") {
        Some(4)
    } else if element.is_unqualified_tag_exact("h5") {
        Some(5)
    } else if element.is_unqualified_tag_exact("h6") {
        Some(6)
    } else {
        None
    }
}

impl HeadingLevels {
    fn check_document(ctx: &mut LintContext<'_>, document: &MarkupDocument<'_>) {
        let mut headings: Vec<HeadingInfo> = Vec::new();

        document.walk_branched_elements(&mut |element, branches| {
            if let Some(level) = heading_level(&element) {
                headings.push(HeadingInfo {
                    level,
                    range: element.range(),
                    branches: branches.to_vec(),
                });
            }
        });

        // Sort by document order (source offset)
        headings.sort_by_key(|h| h.range.start);

        let mut reported: Vec<(u32, u8)> = Vec::new();
        for (index, heading) in headings.iter().enumerate() {
            // A heading of another `v-if` branch never comes before this one.
            let Some(prior) = headings
                .iter()
                .take(index)
                .rev()
                .find(|prior| MarkupBranch::can_coexist(&prior.branches, &heading.branches))
            else {
                continue;
            };
            let prev_level = prior.level;
            if heading.level > prev_level + 1 {
                // Branches that skip the same levels after the same heading share one report.
                let skip = (prior.range.start, heading.level);
                if reported.contains(&skip) {
                    continue;
                }
                reported.push(skip);
                let message = ctx.t_fmt(
                    "a11y/heading-levels.message",
                    &[
                        ("from", &cstr!("h{prev_level}")),
                        ("to", &cstr!("h{}", heading.level)),
                    ],
                );
                let help = ctx.t("a11y/heading-levels.help");
                let diag = LintDiagnostic::warn(
                    META.name,
                    message,
                    heading.range.start,
                    heading.range.end,
                )
                .with_help(help.into_owned());
                ctx.report(diag);
            }
        }
    }
}

impl MarkupRule for HeadingLevels {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::Document
    }

    fn enter_document(&self, ctx: &mut MarkupContext<'_, '_>, document: &MarkupDocument) {
        Self::check_document(ctx.lint(), document);
    }
}

impl Rule for HeadingLevels {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    fn jsx_needs_lowering(&self) -> bool {
        // Heading state is scoped to each lowered render root, matching the
        // legacy fallback. The direct OXC document covers the whole program.
        true
    }

    fn run_on_template<'a>(&self, ctx: &mut LintContext<'a>, root: &RootNode<'a>) {
        let document = MarkupDocument::new(root, TemplateSyntax::Vue);
        Self::check_document(ctx, &document);
    }
}

#[cfg(test)]
mod tests {
    use super::HeadingLevels;
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(HeadingLevels));
        Linter::with_registry(registry)
    }

    #[test]
    fn test_valid_sequential() {
        let linter = create_linter();
        let result =
            linter.lint_template(r#"<h1>Title</h1><h2>Section</h2><h3>Sub</h3>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_same_level() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<h2>Section A</h2><h2>Section B</h2>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_decrease() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<h1>Title</h1><h2>Section</h2><h3>Sub</h3><h2>Back</h2>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_single_heading() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<h3>Only heading</h3>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_no_headings() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<div>content</div>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_invalid_skip_h1_to_h3() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<h1>Title</h1><h3>Subsection</h3>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_skip_h2_to_h4() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<h1>T</h1><h2>S</h2><h4>Sub</h4>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_skip_h1_to_h4() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<h1>Title</h1><h4>Deep</h4>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_multiple_skips() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<h1>T</h1><h3>S</h3><h6>D</h6>"#, "test.vue");
        // h1→h3 skip, h3→h6 skip
        assert_eq!(result.warning_count, 2);
    }

    #[test]
    fn headings_of_exclusive_branches_do_not_follow_each_other() {
        let linter = create_linter();
        for (template, expected) in [
            (r##"<h1 v-if="a">A</h1><h3 v-else>B</h3>"##, 0),
            (
                r##"<h2>S</h2><div v-if="a"><h2>A</h2></div><div v-else><h3>B</h3></div>"##,
                0,
            ),
            (r##"<h3>S</h3><h2 v-if="a">A</h2><h4 v-else>B</h4>"##, 0),
            (r##"<h1>T</h1><h3 v-if="a">A</h3><h3 v-else>B</h3>"##, 1),
            (r##"<h1 v-if="a">A</h1><h3 v-if="b">B</h3>"##, 1),
            (
                r##"<div v-if="a"><h1>A</h1><h3>B</h3></div><p v-else>C</p>"##,
                1,
            ),
            (r##"<h1>T</h1><h2 v-if="a">A</h2><h4 v-else>B</h4>"##, 1),
            (r##"<h1>T</h1><h2 v-if="a">A</h2><h3 v-else>B</h3>"##, 1),
            (r##"<h1>T</h1><h3 v-if="a">A</h3><h4 v-else>B</h4>"##, 2),
            (
                r##"<h1>T</h1><h3 v-if="a">A</h3><h2 v-else-if="b">B</h2><h3 v-else>C</h3>"##,
                1,
            ),
        ] {
            let source = vize_shared_lib::cstr!("<template>{template}</template>");
            let result = linter.lint_sfc(&source, "test.vue");
            assert_eq!(result.warning_count, expected, "{template}");
        }
    }
}
