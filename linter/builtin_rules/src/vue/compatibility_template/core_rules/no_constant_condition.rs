//! `vue/no-constant-condition` compatibility rule.

use super::super::core_checks::{
    CoreKind, check_directive as check_core_directive, check_expression,
};
use vize_ast::{DirectiveNode, ElementNode, InterpolationNode};
use vize_ir_l1::markup::entity::EntityContext;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "vue/no-constant-condition",
    description: "Disallow constant conditions in template expressions",
    category: RuleCategory::Recommended,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Disallow constant conditions in template expressions.
pub struct NoConstantCondition;

impl Rule for NoConstantCondition {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> vize_linter_rule::rule::RuleHooks {
        vize_linter_rule::rule::RuleHooks::DIRECTIVE
            .union(vize_linter_rule::rule::RuleHooks::INTERPOLATION)
    }

    fn check_interpolation<'a>(
        &self,
        ctx: &mut LintContext<'a>,
        interpolation: &InterpolationNode<'a>,
    ) {
        check_expression(
            ctx,
            &interpolation.content,
            CoreKind::NoConstantCondition,
            EntityContext::Text,
        );
    }

    fn check_directive<'a>(
        &self,
        ctx: &mut LintContext<'a>,
        _element: &ElementNode<'a>,
        directive: &DirectiveNode<'a>,
    ) {
        check_core_directive(ctx, directive, CoreKind::NoConstantCondition);
    }
}
