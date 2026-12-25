//! type/prefer-return-this-type
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "type/prefer-return-this-type",
    description: "Enforce that `this` is used when only `this` type is returned.",
    category: RuleCategory::TypeAware,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Metadata for `type/prefer-return-this-type`.
#[derive(Default)]
pub struct PreferReturnThisType;

impl Rule for PreferReturnThisType {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    metadata_only_type_rule!();
}
