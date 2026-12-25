//! What the linter's own tests read of a rule batch.

use super::{MarkupRules, MarkupTraversal, RankedMarkupRule};

impl RankedMarkupRule<'_> {
    /// Which nodes the rule reads.
    pub fn traversal(&self) -> MarkupTraversal {
        self.traversal
    }
}

impl<'r> MarkupRules<'r> {
    /// The rules that read directives, and whether their list stays inline.
    pub fn directive_dispatch(&self) -> (&[&'r RankedMarkupRule<'r>], bool) {
        (&self.directives, !self.directives.spilled())
    }
}
