//! vue/no-template-key
//!
//! Disallow `key` attribute on `<template>`.
//!
//! Vue does not allow `key` attribute on `<template>` elements.
//! Use `key` on real elements or components instead.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <template :key="section">
//!   <div>{{ item }}</div>
//! </template>
//! ```
//!
//! ### Valid
//! ```vue
//! <template v-for="item in items" :key="item.id">
//!   <div>{{ item }}</div>
//! </template>
//! ```

use crate::context::{CallbackSite, LintContext};
use crate::diagnostic::Severity;
use crate::markup::{
    MarkupContext, MarkupDocument, MarkupRule, MarkupRuleRequirements, MarkupTraversal,
};
use crate::rule::{Rule, RuleCategory, RuleMeta};
use vize_relief::{ElementNode, PropNode};

static META: RuleMeta = RuleMeta {
    name: "vue/no-template-key",
    description: "Disallow `key` attribute on `<template>`",
    category: RuleCategory::Essential,
    fixable: false,
    default_severity: Severity::Error,
};

/// Disallow a `key` attribute on `<template>`.
pub struct NoTemplateKey;

impl MarkupRule for NoTemplateKey {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::Document
    }

    fn markup_requirements(&self, _: MarkupTraversal) -> MarkupRuleRequirements {
        MarkupRuleRequirements {
            source_headers_only: true,
            ..MarkupRuleRequirements::default()
        }
    }

    fn enter_document(&self, ctx: &mut MarkupContext<'_, '_>, document: &MarkupDocument) {
        document.walk_lint_headers(&mut |element| {
            element.walk_template_keys(&mut |start, range| {
                let lint = ctx.lint();
                lint.at_callback_site(CallbackSite::Element(start), |lint| {
                    lint.error_at_with_help(
                        lint.t("vue/no-template-key.message"),
                        range,
                        lint.t("vue/no-template-key.help"),
                    );
                });
            });
        });
    }
}

impl Rule for NoTemplateKey {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> crate::rule::RuleHooks {
        crate::rule::RuleHooks::ELEMENT
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        // Only check <template> elements
        if element.tag != "template" {
            return;
        }

        let has_v_for = element.props.iter().any(|prop| match prop {
            PropNode::Directive(dir) => dir.name == "for",
            _ => false,
        });

        // Check for key attribute or :key directive
        for prop in element.props.iter() {
            match prop {
                PropNode::Attribute(attr) => {
                    if attr.name == "key" && !has_v_for {
                        ctx.error_with_help(
                            ctx.t("vue/no-template-key.message"),
                            &attr.loc,
                            ctx.t("vue/no-template-key.help"),
                        );
                    }
                }
                PropNode::Directive(dir) => {
                    if dir.name == "bind"
                        && let Some(vize_relief::ExpressionNode::Simple(arg)) = &dir.arg
                        && arg.is_static
                        && arg.content == "key"
                        && !has_v_for
                    {
                        ctx.error_with_help(
                            ctx.t("vue/no-template-key.message"),
                            &dir.loc,
                            ctx.t("vue/no-template-key.help"),
                        );
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::NoTemplateKey;
    use crate::linter::Linter;
    use crate::rule::RuleRegistry;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(NoTemplateKey));
        Linter::with_registry(registry)
    }

    #[test]
    fn test_valid_no_key_on_template() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<template v-for="item in items"><div :key="item.id">{{ item }}</div></template>"#,
            "test.vue",
        );
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_invalid_key_on_template() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<template :key="section"><div>{{ item }}</div></template>"#,
            "test.vue",
        );
        assert_eq!(result.error_count, 1);
    }

    #[test]
    fn test_valid_key_on_template_v_for() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<template v-for="item in items" :key="item.id"><div>{{ item }}</div></template>"#,
            "test.vue",
        );
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_valid_key_on_div() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<div v-for="item in items" :key="item.id">{{ item }}</div>"#,
            "test.vue",
        );
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn dynamic_argument_is_not_a_key() {
        let result = create_linter().lint_template(
            r#"<div><template v-if="show" :[key]="value"><p /></template></div>"#,
            "test.vue",
        );
        assert_eq!(result.error_count, 0, "{:?}", result.diagnostics);
    }
}
