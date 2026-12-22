//! The rule with the `additionalDirectives` option.

use super::{META, RequireToggleInsideTransition};
use crate::context::LintContext;
use crate::rule::{Rule, RuleMeta};
use vize_l0::CompactString;
use vize_relief::ElementNode;

/// `vue/require-toggle-inside-transition` with project directives that also
/// toggle the wrapped element.
pub struct ConfiguredRequireToggleInsideTransition {
    additional_directives: Vec<CompactString>,
}

impl ConfiguredRequireToggleInsideTransition {
    /// Accept each named directive (without `v-`) as a toggle.
    pub fn new<'n>(additional_directives: impl IntoIterator<Item = &'n str>) -> Self {
        Self {
            additional_directives: additional_directives
                .into_iter()
                .map(CompactString::from)
                .collect(),
        }
    }
}

impl Rule for ConfiguredRequireToggleInsideTransition {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> crate::rule::RuleHooks {
        crate::rule::RuleHooks::ELEMENT
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        RequireToggleInsideTransition::check(ctx, element, &self.additional_directives);
    }
}
