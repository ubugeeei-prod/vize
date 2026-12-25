//! type/no-unnecessary-template-expression
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "type/no-unnecessary-template-expression",
    description: "Disallow template literals that wrap a single expression unnecessarily.",
    category: RuleCategory::TypeAware,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Metadata for `type/no-unnecessary-template-expression`.
#[derive(Default)]
pub struct NoUnnecessaryTemplateExpression;

impl Rule for NoUnnecessaryTemplateExpression {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    metadata_only_type_rule!();
}
