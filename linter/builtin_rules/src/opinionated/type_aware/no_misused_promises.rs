//! type/no-misused-promises
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "type/no-misused-promises",
    description: "Disallow Promises in places not designed to handle them.",
    category: RuleCategory::TypeAware,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Metadata for `type/no-misused-promises`.
#[derive(Default)]
pub struct NoMisusedPromises;

impl Rule for NoMisusedPromises {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    metadata_only_type_rule!();
}
