//! type/no-duplicate-type-constituents
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "type/no-duplicate-type-constituents",
    description: "Disallow duplicate union or intersection constituents.",
    category: RuleCategory::TypeAware,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Metadata for `type/no-duplicate-type-constituents`.
#[derive(Default)]
pub struct NoDuplicateTypeConstituents;

impl Rule for NoDuplicateTypeConstituents {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    metadata_only_type_rule!();
}
