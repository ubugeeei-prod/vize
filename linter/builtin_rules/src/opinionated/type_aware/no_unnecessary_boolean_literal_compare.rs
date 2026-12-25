//! type/no-unnecessary-boolean-literal-compare
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "type/no-unnecessary-boolean-literal-compare",
    description: "Disallow unnecessary comparisons against boolean literals.",
    category: RuleCategory::TypeAware,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Metadata for `type/no-unnecessary-boolean-literal-compare`.
#[derive(Default)]
pub struct NoUnnecessaryBooleanLiteralCompare;

impl Rule for NoUnnecessaryBooleanLiteralCompare {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    metadata_only_type_rule!();
}
