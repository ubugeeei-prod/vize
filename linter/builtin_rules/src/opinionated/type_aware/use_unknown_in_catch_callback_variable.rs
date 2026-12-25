//! type/use-unknown-in-catch-callback-variable
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "type/use-unknown-in-catch-callback-variable",
    description: "Require Promise catch callback variables to use an explicit unknown annotation.",
    category: RuleCategory::TypeAware,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Metadata for `type/use-unknown-in-catch-callback-variable`.
#[derive(Default)]
pub struct UseUnknownInCatchCallbackVariable;

impl Rule for UseUnknownInCatchCallbackVariable {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    metadata_only_type_rule!();
}
