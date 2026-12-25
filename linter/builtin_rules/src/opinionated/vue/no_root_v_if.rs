//! vue/no-root-v-if
//!
//! Disallow `v-if` on the single root element of a component template.
//!
//! When a template has exactly one root element and that element carries a
//! `v-if`, the whole component can render nothing when the condition is false.
//! That is rarely the intent and is easy to miss in review. Wrapping the
//! conditional content in an always-present root element, or using `v-show`
//! instead, makes the rendering behavior explicit.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <template>
//!   <div v-if="show">content</div>
//! </template>
//! ```
//!
//! ### Valid
//! ```vue
//! <template>
//!   <div>
//!     <p v-if="show">content</p>
//!   </div>
//! </template>
//! ```
//!
//! ```vue
//! <template>
//!   <div v-show="show">content</div>
//! </template>
//! ```

use vize_ast::{ElementNode, PropNode, RootNode, TemplateChildNode};
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::ir::ByteRange;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "vue/no-root-v-if",
    description: "Disallow v-if on the single root element of a template",
    category: RuleCategory::Recommended,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Disallow `v-if` on the single root element of a template.
pub struct NoRootVIf;

impl NoRootVIf {
    /// A text node that is only whitespace is layout noise between root
    /// elements and is ignored when deciding how many roots a template has.
    fn is_ignorable(child: &TemplateChildNode) -> bool {
        match child {
            TemplateChildNode::Comment(_) => true,
            TemplateChildNode::Text(text) => text.content.trim().is_empty(),
            // eslint-plugin-vue defines this rule around the root element.
            // Root interpolations do not provide an alternate element for the
            // conditional root and therefore do not make it safe.
            TemplateChildNode::Interpolation(_) => true,
            _ => false,
        }
    }

    /// Return the `v-if` directive location on this element, if present.
    fn v_if_location<'e>(element: &'e ElementNode<'_>) -> Option<&'e vize_ast::SourceLocation> {
        for prop in &element.props {
            if let PropNode::Directive(dir) = prop
                && dir.name == "if"
            {
                return Some(&dir.loc);
            }
        }
        None
    }

    fn has_single_conditional_root(root: &RootNode<'_>) -> bool {
        let mut sole_element: Option<&ElementNode<'_>> = None;
        for child in &root.children {
            if Self::is_ignorable(child) {
                continue;
            }
            match child {
                TemplateChildNode::Element(element) if sole_element.is_none() => {
                    sole_element = Some(element);
                }
                _ => return false,
            }
        }
        sole_element.is_some_and(|element| Self::v_if_location(element).is_some())
    }

    fn report(&self, ctx: &mut LintContext<'_>, range: ByteRange) {
        ctx.warn_at_with_help(
            ctx.t("vue/no-root-v-if.message"),
            range,
            ctx.t("vue/no-root-v-if.help"),
        );
    }
}

impl Rule for NoRootVIf {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> vize_linter_rule::rule::RuleHooks {
        vize_linter_rule::rule::RuleHooks::TEMPLATE
    }

    fn run_on_sfc<'a>(&self, ctx: &mut LintContext<'a>) {
        let Some(template) = ctx.sfc_descriptor().and_then(|sfc| sfc.template.as_ref()) else {
            return;
        };
        if template.src.is_some()
            || !vize_ir_l1::container::lang::is_html_template(template.lang.as_deref())
        {
            return;
        }
        let allocator = vize_shared_lib::Allocator::default();
        let (root, _) = vize_parser::Parser::new(&allocator, template.content.as_ref()).parse();
        if Self::has_single_conditional_root(&root) {
            self.report(
                ctx,
                ByteRange::new(template.loc.tag_start as u32, template.loc.tag_end as u32),
            );
        }
    }

    fn run_on_template<'a>(&self, ctx: &mut LintContext<'a>, root: &RootNode<'a>) {
        if ctx.sfc_descriptor().is_none() && Self::has_single_conditional_root(root) {
            self.report(ctx, ByteRange::new(0, ctx.source.len() as u32));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::NoRootVIf;
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(NoRootVIf));
        Linter::with_registry(registry)
    }

    #[test]
    fn test_invalid_single_root_with_v_if() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<div v-if="show">content</div>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
        assert_eq!(result.diagnostics[0].rule_name, "vue/no-root-v-if");
        insta::assert_debug_snapshot!(result.diagnostics);
    }

    #[test]
    fn test_invalid_single_root_with_v_if_surrounded_by_whitespace() {
        let linter = create_linter();
        let result = linter.lint_template("\n  <div v-if=\"show\">content</div>\n  ", "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_single_root_with_v_if_and_comment() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<!-- header --><div v-if="show">content</div>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_single_element_root_with_a_sibling_interpolation() {
        let result = create_linter().lint_template(
            r#"<div v-if="show">content</div>{{ diagnostic }}"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 1, "{:?}", result.diagnostics);
    }

    #[test]
    fn sfc_reports_the_whole_template_body_like_upstream() {
        let source =
            "<template>\n  <div v-if=\"show\">content</div>\n</template>\n<script setup />";
        let result = create_linter().lint_sfc(source, "ConditionalRoot.vue");
        assert_eq!(result.warning_count, 1);
        assert_eq!(result.diagnostics[0].start, 0);
        assert_eq!(
            result.diagnostics[0].end,
            source.find("</template>").unwrap() as u32 + "</template>".len() as u32
        );
    }

    #[test]
    fn explicit_html_template_language_is_still_vue_template_syntax() {
        let source = r#"<template lang="html"><div v-if="show" /></template>"#;
        let result = create_linter().lint_sfc(source, "ConditionalRoot.vue");
        assert_eq!(result.warning_count, 1, "{:?}", result.diagnostics);
    }

    #[test]
    fn test_valid_root_without_v_if() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<div>content</div>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_nested_v_if() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<div><p v-if="show">content</p></div>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_root_with_v_show() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<div v-show="show">content</div>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_multiple_roots_with_v_if_v_else() {
        let linter = create_linter();
        // Multiple root elements: v-if pairs with v-else, so the component
        // always renders something. This rule should not fire.
        let result =
            linter.lint_template(r#"<div v-if="show">a</div><div v-else>b</div>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_multiple_roots() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<header>h</header><main v-if="show">m</main>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 0);
    }
}
