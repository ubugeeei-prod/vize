//! html/no-consecutive-br
//!
//! Warn against consecutive `<br>` elements. Multiple `<br>` tags typically
//! indicate that `<p>` elements or CSS margins should be used instead.
//! Based on markuplint's `no-consecutive-br` rule.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <template>
//!   <p>First paragraph<br><br>Second paragraph</p>
//! </template>
//! ```
//!
//! ### Valid
//! ```vue
//! <template>
//!   <p>First paragraph</p>
//!   <p>Second paragraph</p>
//! </template>
//! ```

use vize_ast::{ElementNode, ElementType, TemplateChildNode};
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::markup::{MarkupContext, MarkupElement, MarkupNode, MarkupRule};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "html/no-consecutive-br",
    description: "Disallow consecutive <br> elements",
    category: RuleCategory::HtmlConformance,
    fixable: false,
    default_severity: Severity::Warning,
};

#[derive(Default)]
/// Implements the `html/no-consecutive-br` lint rule.
pub struct NoConsecutiveBr;

/// Where a `<br>` stands in a `v-if` chain.
#[derive(Clone, Copy, PartialEq, Eq)]
enum BreakBranch {
    None,
    /// `v-if`
    First,
    /// `v-else-if` or `v-else`
    Later,
}

impl BreakBranch {
    fn of(element: &MarkupElement<'_>) -> Self {
        let mut branch = Self::None;
        for (name, found) in [
            ("if", Self::First),
            ("else-if", Self::Later),
            ("else", Self::Later),
        ] {
            element.walk_authored_directive_ranges(name, &mut |_| branch = found);
        }
        branch
    }
}

/// The run of `<br>` siblings before the current node.
#[derive(Default)]
struct BreakRun {
    /// A `<br>` can render right before the current node.
    after_break: bool,
    /// The same, before the last `v-if` chain.
    before_chain: bool,
}

impl BreakRun {
    /// Add a `<br>`. Returns whether it can render right after another one.
    ///
    /// The branches of a `v-if` chain never render together, so a later branch
    /// only follows what stands before the chain.
    fn enter(&mut self, branch: BreakBranch) -> bool {
        let consecutive = if branch == BreakBranch::Later {
            self.before_chain
        } else {
            self.after_break
        };
        if branch != BreakBranch::Later {
            self.before_chain = self.after_break;
        }
        self.after_break = true;
        consecutive
    }

    /// Pass an element that is no `<br>`. It ends the run, but the later
    /// branches of its chain still follow what stands before the chain.
    fn pass(&mut self, branch: BreakBranch) {
        self.before_chain = match branch {
            BreakBranch::None => false,
            BreakBranch::First => self.after_break,
            BreakBranch::Later => self.before_chain,
        };
        self.after_break = false;
    }

    fn reset(&mut self) {
        *self = Self::default();
    }
}

impl NoConsecutiveBr {
    fn check_markup_children<'a>(ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        if element.is_component() {
            return;
        }

        let mut run = BreakRun::default();

        element.walk_children(&mut |child| match child {
            MarkupNode::Element(child) if child.is_unqualified_tag_exact("br") => {
                if run.enter(BreakBranch::of(&child)) {
                    let message = ctx.lint().t("html/no-consecutive-br.message");
                    let help = ctx.lint().t("html/no-consecutive-br.help");
                    ctx.lint().warn_at_with_help(message, child.range(), help);
                }
            }
            MarkupNode::Element(child) => run.pass(BreakBranch::of(&child)),
            MarkupNode::Text(text) => {
                if text.is_significant() {
                    run.reset();
                }
            }
            MarkupNode::Comment(_) => {}
            _ => {
                run.reset();
            }
        });
    }
}

impl MarkupRule for NoConsecutiveBr {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> vize_linter_rule::markup::MarkupTraversal {
        vize_linter_rule::markup::MarkupTraversal::Elements
    }

    fn enter_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        Self::check_markup_children(ctx, element);
    }
}

impl Rule for NoConsecutiveBr {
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
        if element.tag_type == ElementType::Component {
            return;
        }

        let mut run = BreakRun::default();

        for child in &element.children {
            match child {
                TemplateChildNode::Element(el) if el.tag == "br" => {
                    if run.enter(BreakBranch::of(&MarkupElement::new(el))) {
                        let message = ctx.t("html/no-consecutive-br.message");
                        let help = ctx.t("html/no-consecutive-br.help");
                        ctx.warn_with_help(message, &el.loc, help);
                    }
                }
                TemplateChildNode::Element(el) => {
                    run.pass(BreakBranch::of(&MarkupElement::new(el)));
                }
                TemplateChildNode::Text(text) => {
                    // Only whitespace text between <br> tags doesn't reset
                    if !text.content.trim().is_empty() {
                        run.reset();
                    }
                }
                TemplateChildNode::Comment(_) => {
                    // Comments don't reset
                }
                _ => {
                    run.reset();
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::NoConsecutiveBr;
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(NoConsecutiveBr));
        Linter::with_registry(registry)
    }

    #[test]
    fn test_valid_single_br() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<p>line1<br>line2</p>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_br_separated_by_content() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<p>line1<br>middle<br>line2</p>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_no_br() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<p>text</p>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_invalid_consecutive_br() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<p>text<br><br>more</p>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_consecutive_br_with_whitespace() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<p>text<br> <br>more</p>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_three_consecutive_br() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<p>text<br><br><br>more</p>"#, "test.vue");
        // Second and third <br> both trigger
        assert_eq!(result.warning_count, 2);
    }

    #[test]
    fn breaks_of_exclusive_branches_are_not_consecutive() {
        let linter = create_linter();
        for (template, expected) in [
            (r##"<p>a<br v-if="x"><br v-else>b</p>"##, 0),
            (
                r##"<p>a<br v-if="x" class="s"><br v-else-if="y" class="m"><br v-else>b</p>"##,
                0,
            ),
            (r##"<p>a<br v-if="x"><br v-if="y">b</p>"##, 1),
            (r##"<p>a<br><br v-if="x"><br v-else>b</p>"##, 2),
            (r##"<p>a<br v-if="x"><br v-else><br>b</p>"##, 1),
            (
                r##"<p><br><span v-if="x"></span><br v-else-if="y"><br v-else></p>"##,
                2,
            ),
            (
                r##"<p><br><br v-if="x"><span v-else-if="y"></span><br v-else></p>"##,
                2,
            ),
            (r##"<p>a<span v-if="x"></span><br v-else>b</p>"##, 0),
            (r##"<p><br><span v-if="x"></span><br v-if="y"></p>"##, 0),
        ] {
            let source = vize_shared_lib::cstr!("<template>{template}</template>");
            let result = linter.lint_sfc(&source, "test.vue");
            assert_eq!(result.warning_count, expected, "{template}");
        }
    }
}
