//! type/return-await
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "type/return-await",
    description: "Enforce consistent use of `return await` based on context and configuration.",
    category: RuleCategory::TypeAware,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Metadata for `type/return-await`.
#[derive(Default)]
pub struct ReturnAwait;

impl Rule for ReturnAwait {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    metadata_only_type_rule!();
}
