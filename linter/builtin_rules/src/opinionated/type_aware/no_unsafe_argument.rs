//! type/no-unsafe-argument
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "type/no-unsafe-argument",
    description: "Disallow calling a function with a value of type `any`.",
    category: RuleCategory::TypeAware,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Metadata for `type/no-unsafe-argument`.
#[derive(Default)]
pub struct NoUnsafeArgument;

impl Rule for NoUnsafeArgument {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    metadata_only_type_rule!();
}
