//! type/no-unnecessary-type-assertion
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "type/no-unnecessary-type-assertion",
    description: "Disallow type assertions that do not change the expression type.",
    category: RuleCategory::TypeAware,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Metadata for `type/no-unnecessary-type-assertion`.
#[derive(Default)]
pub struct NoUnnecessaryTypeAssertion;

impl Rule for NoUnnecessaryTypeAssertion {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    metadata_only_type_rule!();
}
