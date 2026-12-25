//! `vue/no-negated-condition` compatibility rule.

use super::super::core_checks::{
    CoreKind, check_directive as check_core_directive, check_expression, check_sfc_styles,
};
use vize_ast::{DirectiveNode, ElementNode, InterpolationNode};
use vize_ir_l1::markup::entity::EntityContext;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "vue/no-negated-condition",
    description: "Disallow negated ternary conditions in template expressions",
    category: RuleCategory::Recommended,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Disallow negated ternary conditions in template expressions.
pub struct NoNegatedCondition;

impl Rule for NoNegatedCondition {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> vize_linter_rule::rule::RuleHooks {
        vize_linter_rule::rule::RuleHooks::DIRECTIVE
            .union(vize_linter_rule::rule::RuleHooks::INTERPOLATION)
    }

    fn run_on_sfc<'a>(&self, ctx: &mut LintContext<'a>) {
        check_sfc_styles(ctx, CoreKind::NoNegatedCondition);
    }

    fn check_interpolation<'a>(
        &self,
        ctx: &mut LintContext<'a>,
        interpolation: &InterpolationNode<'a>,
    ) {
        check_expression(
            ctx,
            &interpolation.content,
            CoreKind::NoNegatedCondition,
            EntityContext::Text,
        );
    }

    fn check_directive<'a>(
        &self,
        ctx: &mut LintContext<'a>,
        _element: &ElementNode<'a>,
        directive: &DirectiveNode<'a>,
    ) {
        check_core_directive(ctx, directive, CoreKind::NoNegatedCondition);
    }
}
