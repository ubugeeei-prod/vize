//! html/no-duplicate-dt
//!
//! Detect duplicate `<dt>` term definitions within a `<dl>` element.
//! Based on markuplint's `no-duplicate-dt` rule.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <template>
//!   <dl>
//!     <dt>Term A</dt>
//!     <dd>Definition 1</dd>
//!     <dt>Term A</dt>
//!     <dd>Definition 2</dd>
//!   </dl>
//! </template>
//! ```
//!
//! ### Valid
//! ```vue
//! <template>
//!   <dl>
//!     <dt>Term A</dt>
//!     <dd>Definition A</dd>
//!     <dt>Term B</dt>
//!     <dd>Definition B</dd>
//!   </dl>
//!   <dl>
//!     <dt>Item {{ first }}</dt>
//!     <dd>Definition A</dd>
//!     <dt>Item {{ second }}</dt>
//!     <dd>Definition B</dd>
//!   </dl>
//! </template>
//! ```

use vize_ast::ElementNode;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::markup::{MarkupContext, MarkupElement, MarkupNode, MarkupRule};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};
use vize_shared_lib::FxHashMap;
use vize_shared_lib::String;
use vize_shared_lib::ToCompactString;

static META: RuleMeta = RuleMeta {
    name: "html/no-duplicate-dt",
    description: "Disallow duplicate <dt> names in <dl>",
    category: RuleCategory::HtmlConformance,
    fixable: false,
    default_severity: Severity::Warning,
};

#[derive(Default)]
/// Implements the `html/no-duplicate-dt` lint rule.
pub struct NoDuplicateDt;

impl NoDuplicateDt {
    fn check_element(ctx: &mut LintContext<'_>, element: &MarkupElement<'_>) {
        if element.is_component() || !element.is_unqualified_tag_exact("dl") {
            return;
        }

        let mut seen: FxHashMap<String, Vec<Option<u32>>> = FxHashMap::default();
        let mut chain = None;
        let mut chains = 0;

        element.walk_children(&mut |child| {
            let MarkupNode::Element(el) = child else {
                return;
            };
            match branch_position(&el) {
                BranchPosition::First => {
                    chains += 1;
                    chain = Some(chains);
                }
                BranchPosition::Later => {}
                BranchPosition::None => chain = None,
            }

            if !el.is_unqualified_tag_exact("dt") {
                return;
            }
            let Some(term) = static_term(&el) else {
                return;
            };
            let earlier = seen.entry(term.clone()).or_default();
            // Two branches of one `v-if` chain never render together.
            if earlier
                .iter()
                .any(|other| other.is_none() || *other != chain)
            {
                let message = ctx.t_fmt("html/no-duplicate-dt.message", &[("term", term.as_str())]);
                let help = ctx.t("html/no-duplicate-dt.help");
                ctx.warn_at_with_help(message, el.range(), help);
            }
            earlier.push(chain);
        });
    }
}

/// Where an element sits in a `v-if` / `v-else-if` / `v-else` chain.
enum BranchPosition {
    None,
    First,
    Later,
}

fn branch_position(element: &MarkupElement<'_>) -> BranchPosition {
    let mut position = BranchPosition::None;
    element.walk_structural_bindings(&mut |binding| match binding.arg_name() {
        Some("if") => position = BranchPosition::First,
        Some("else-if" | "else") => position = BranchPosition::Later,
        _ => {}
    });
    position
}

/// The trimmed term, or `None` when it is empty or not only static text.
fn static_term(element: &MarkupElement<'_>) -> Option<String> {
    let mut is_static = true;
    element.walk_children(&mut |child| {
        is_static &= matches!(child, MarkupNode::Text(_) | MarkupNode::Comment(_));
    });
    if !is_static {
        return None;
    }
    let text = element.direct_text_content();
    let term = text.trim();
    (!term.is_empty()).then(|| term.to_compact_string())
}

impl MarkupRule for NoDuplicateDt {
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

impl Rule for NoDuplicateDt {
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
    use super::NoDuplicateDt;
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(NoDuplicateDt));
        Linter::with_registry(registry)
    }

    #[test]
    fn test_valid_unique_dt() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<dl><dt>A</dt><dd>def A</dd><dt>B</dt><dd>def B</dd></dl>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_no_dt() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<dl></dl>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_not_dl() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<div>text</div>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_invalid_duplicate_dt() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<dl><dt>A</dt><dd>def 1</dd><dt>A</dt><dd>def 2</dd></dl>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_triple_duplicate() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<dl><dt>X</dt><dd>1</dd><dt>X</dt><dd>2</dd><dt>X</dt><dd>3</dd></dl>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 2);
    }

    #[test]
    fn only_static_terms_that_render_together_are_reported() {
        let source = include_str!(
            "../../../../tests/_fixtures/differential/linter/no-duplicate-dt-dynamic-terms/Case.vue.txt"
        );
        let result = create_linter().lint_sfc(source, "Case.vue");
        let expected: Vec<u32> = source
            .match_indices("<dt data-repeated")
            .map(|(offset, _)| offset as u32)
            .collect();
        let actual: Vec<u32> = result
            .diagnostics
            .iter()
            .map(|diagnostic| diagnostic.start)
            .collect();
        assert_eq!(expected.len(), 4);
        assert_eq!(actual, expected);
    }
}
