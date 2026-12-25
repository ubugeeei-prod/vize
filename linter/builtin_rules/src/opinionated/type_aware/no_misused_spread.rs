//! type/no-misused-spread
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "type/no-misused-spread",
    description: "Disallow spreading values into incompatible positions.",
    category: RuleCategory::TypeAware,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Metadata for `type/no-misused-spread`.
#[derive(Default)]
pub struct NoMisusedSpread;

impl Rule for NoMisusedSpread {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    metadata_only_type_rule!();
}
