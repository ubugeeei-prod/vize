//! type/no-implied-eval
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "type/no-implied-eval",
    description: "Disallow string-based dynamic code execution APIs.",
    category: RuleCategory::TypeAware,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Metadata for `type/no-implied-eval`.
#[derive(Default)]
pub struct NoImpliedEval;

impl Rule for NoImpliedEval {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    metadata_only_type_rule!();
}
