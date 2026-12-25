//! type/no-unnecessary-type-arguments
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "type/no-unnecessary-type-arguments",
    description: "Disallow type arguments that are equal to the default.",
    category: RuleCategory::TypeAware,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Metadata for `type/no-unnecessary-type-arguments`.
#[derive(Default)]
pub struct NoUnnecessaryTypeArguments;

impl Rule for NoUnnecessaryTypeArguments {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    metadata_only_type_rule!();
}
