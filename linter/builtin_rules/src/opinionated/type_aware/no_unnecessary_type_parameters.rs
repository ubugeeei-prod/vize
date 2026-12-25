//! type/no-unnecessary-type-parameters
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "type/no-unnecessary-type-parameters",
    description: "Disallow type parameters that are not used more than once.",
    category: RuleCategory::TypeAware,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Metadata for `type/no-unnecessary-type-parameters`.
#[derive(Default)]
pub struct NoUnnecessaryTypeParameters;

impl Rule for NoUnnecessaryTypeParameters {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    metadata_only_type_rule!();
}
