//! type/only-throw-error
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "type/only-throw-error",
    description: "Require thrown values to be Error-like.",
    category: RuleCategory::TypeAware,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Metadata for `type/only-throw-error`.
#[derive(Default)]
pub struct OnlyThrowError;

impl Rule for OnlyThrowError {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    metadata_only_type_rule!();
}
