//! The built-in script rules one linter runs.

use std::sync::OnceLock;

use super::{BuiltinScriptRuleEntry, Linter, VAPOR_ONLY_SCRIPT_RULES, builtin_script_rule_entry};

/// [`Linter::script_rules`] with the host's selection applied, resolved on
/// first use instead of for every file. A builder that changes the selection
/// replaces it with an empty one.
#[derive(Default)]
pub(crate) struct ActiveScriptRules(OnceLock<Box<[ActiveScriptRule]>>);

struct ActiveScriptRule {
    entry: &'static BuiltinScriptRuleEntry,
    /// A Vapor rule only a preset selected, so it skips vdom components.
    vapor_components_only: bool,
}

pub(super) fn active_builtin_script_rule_entries(
    linter: &Linter,
    vapor_component: bool,
) -> impl Iterator<Item = &'static BuiltinScriptRuleEntry> + '_ {
    linter
        .active_script_rules
        .0
        .get_or_init(|| resolve(linter))
        .iter()
        .filter(move |rule| vapor_component || !rule.vapor_components_only)
        .map(|rule| rule.entry)
}

fn resolve(linter: &Linter) -> Box<[ActiveScriptRule]> {
    linter
        .script_rules
        .iter()
        .copied()
        .filter(|rule_name| linter.is_rule_enabled(rule_name))
        .filter_map(|rule_name| {
            Some(ActiveScriptRule {
                entry: builtin_script_rule_entry(rule_name)?,
                vapor_components_only: VAPOR_ONLY_SCRIPT_RULES.contains(&rule_name)
                    && !linter.explicit_vapor_rules.contains(&rule_name),
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::active_builtin_script_rule_entries;
    use crate::Linter;

    const RULE: &str = "script/no-async-in-computed";

    fn runs(linter: &Linter) -> bool {
        active_builtin_script_rule_entries(linter, true).any(|entry| entry.rule_name == RULE)
    }

    #[test]
    fn a_builder_called_after_a_lint_changes_the_selection() {
        let linter = Linter::new().with_enabled_rules(Some(vec![RULE.into()]));
        assert!(runs(&linter));
        let linter = linter.with_disabled_rules(vec![RULE.into()]);
        assert!(!runs(&linter));
        let linter = linter
            .with_disabled_rules(Vec::new())
            .with_enabled_rules(Some(Vec::new()));
        assert!(!runs(&linter));
        let linter = linter.with_additional_rules(vec![RULE.into()]);
        assert!(runs(&linter));
        let linter = linter.with_disabled_categories(vec!["perf".into()]);
        assert!(!runs(&linter));
    }
}
