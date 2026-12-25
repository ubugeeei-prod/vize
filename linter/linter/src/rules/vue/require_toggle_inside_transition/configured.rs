//! The `additionalDirectives` option of the rule.

use vize_shared_lib::CompactString;

/// `vue/require-toggle-inside-transition` with project directives that also
/// toggle the wrapped element.
pub struct ConfiguredRequireToggleInsideTransition {
    pub(super) additional_directives: Vec<CompactString>,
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
