//! type/related-getter-setter-pairs
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "type/related-getter-setter-pairs",
    description: "Require paired getters and setters to use compatible types.",
    category: RuleCategory::TypeAware,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Metadata for `type/related-getter-setter-pairs`.
#[derive(Default)]
pub struct RelatedGetterSetterPairs;

impl Rule for RelatedGetterSetterPairs {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    metadata_only_type_rule!();
}
