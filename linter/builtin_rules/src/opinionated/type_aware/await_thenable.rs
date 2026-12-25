//! type/await-thenable
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "type/await-thenable",
    description: "Disallow awaiting non-thenable values.",
    category: RuleCategory::TypeAware,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Metadata for `type/await-thenable`.
#[derive(Default)]
pub struct AwaitThenable;

impl Rule for AwaitThenable {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    metadata_only_type_rule!();
}
