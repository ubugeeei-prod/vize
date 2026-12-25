//! vue/valid-v-if
//!
//! Enforce valid `v-if` directives.
//!
//! `v-if` must:
//! - Have an expression
//! - Not be used with `v-else` or `v-else-if` on the same element
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <div v-if></div>
//! <div v-if=""></div>
//! <div v-if="foo" v-else></div>
//! ```
//!
//! ### Valid
//! ```vue
//! <div v-if="foo"></div>
//! <div v-if="foo > 0"></div>
//! ```

use vize_ast::{DirectiveNode, ElementNode, ExpressionNode, PropNode};
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "vue/valid-v-if",
    description: "Enforce valid `v-if` directives",
    category: RuleCategory::Essential,
    fixable: false,
    default_severity: Severity::Error,
};

/// Enforce valid v-if directives
pub struct ValidVIf;

impl Rule for ValidVIf {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> vize_linter_rule::rule::RuleHooks {
        vize_linter_rule::rule::RuleHooks::DIRECTIVE
    }

    fn check_directive<'a>(
        &self,
        ctx: &mut LintContext<'a>,
        element: &ElementNode<'a>,
        directive: &DirectiveNode<'a>,
    ) {
        if directive.name != "if" {
            return;
        }

        // Check 1: v-if must have an expression
        let has_expression = match &directive.exp {
            Some(exp) => !is_empty_expression(exp),
            None => false,
        };

        if !has_expression {
            ctx.error_with_help(
                ctx.t("vue/valid-v-if.missing_expression"),
                &directive.loc,
                ctx.t("vue/valid-v-if.help"),
            );
        }

        // Check 2: v-if does not support arguments
        if let Some(arg) = &directive.arg {
            let loc = match arg {
                ExpressionNode::Simple(simple) => &simple.loc,
                ExpressionNode::Compound(_) => &directive.loc,
            };
            ctx.error_with_help(
                ctx.t("vue/valid-v-if.unexpected_argument"),
                loc,
                ctx.t("vue/valid-v-if.help"),
            );
        }

        // Check 3: v-if does not support modifiers
        for modifier in directive.modifiers.iter() {
            ctx.error_with_help(
                ctx.t("vue/valid-v-if.unexpected_modifier"),
                &modifier.loc,
                ctx.t("vue/valid-v-if.help"),
            );
        }

        // Check 4: v-if should not be used with v-else or v-else-if
        let has_v_else = element.props.iter().any(
            |p| matches!(p, PropNode::Directive(d) if d.name == "else" || d.name == "else-if"),
        );
        if has_v_else {
            ctx.error_with_help(
                ctx.t("vue/valid-v-if.missing_expression"),
                &directive.loc,
                ctx.t("vue/valid-v-if.help"),
            );
        }
    }
}

/// Check if expression is empty
fn is_empty_expression(exp: &ExpressionNode) -> bool {
    match exp {
        ExpressionNode::Simple(s) => s.content.trim().is_empty(),
        ExpressionNode::Compound(c) => c.children.is_empty(),
    }
}

#[cfg(test)]
mod tests {
    use super::ValidVIf;
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;
    use vize_linter_rule::lint_result::LintResult;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(ValidVIf));
        Linter::with_registry(registry)
    }

    fn rule_error_count(result: &LintResult) -> usize {
        result
            .diagnostics
            .iter()
            .filter(|diagnostic| diagnostic.rule_name == "vue/valid-v-if")
            .count()
    }

    #[test]
    fn test_valid_v_if() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<div v-if="foo"></div>"#, "test.vue");
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_valid_v_if_with_comparison() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<div v-if="foo > 0"></div>"#, "test.vue");
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_invalid_v_if_no_expression() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<div v-if></div>"#, "test.vue");
        assert_eq!(rule_error_count(&result), 1);
        assert_eq!(
            result
                .diagnostics
                .iter()
                .filter(|diagnostic| diagnostic.rule_name == "parser/template")
                .count(),
            1
        );
    }

    #[test]
    fn test_invalid_v_if_empty_expression() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<div v-if=""></div>"#, "test.vue");
        assert_eq!(rule_error_count(&result), 1);
        assert_eq!(
            result
                .diagnostics
                .iter()
                .filter(|diagnostic| diagnostic.rule_name == "parser/template")
                .count(),
            1
        );
    }

    #[test]
    fn test_invalid_v_if_with_argument() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<div v-if:foo="visible"></div>"#, "test.vue");
        assert_eq!(result.error_count, 1);
    }

    #[test]
    fn test_invalid_v_if_with_modifier() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<div v-if.foo="visible"></div>"#, "test.vue");
        assert_eq!(result.error_count, 1);
    }
}
