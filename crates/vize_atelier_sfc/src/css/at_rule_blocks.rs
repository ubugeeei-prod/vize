//! The at-rule blocks a scoped CSS scanner is inside.
//!
//! An at-rule block holds rules (`@media`, `@layer`, `@supports`),
//! descriptors (`@font-face`, `@property`, `@page`) or both. The scanners
//! scope the selectors and copy everything else verbatim, so they need the
//! innermost open block after a nested one closes, and the text of a block
//! that is not a rule.

/// Brace depths of the open at-rule blocks, innermost last.
#[derive(Debug, Default)]
pub(crate) struct AtRuleBlocks {
    depths: Vec<u32>,
}

impl AtRuleBlocks {
    /// Enter the at-rule block whose `{` brought the scanner to `brace_depth`.
    pub(crate) fn open(&mut self, brace_depth: u32) {
        self.depths.push(brace_depth);
    }

    /// Leave the blocks a `}` closed: the ones opened deeper than
    /// `brace_depth`. The enclosing block is the innermost one again.
    pub(crate) fn close_to(&mut self, brace_depth: u32) {
        while self.depths.last().is_some_and(|depth| *depth > brace_depth) {
            self.depths.pop();
        }
    }

    /// The brace depth of the innermost open at-rule block; `0` outside one.
    pub(crate) fn depth(&self) -> u32 {
        self.depths.last().copied().unwrap_or(0)
    }
}

/// The text pending before a block's `}` when it is a descriptor (the last
/// declaration of `@font-face { … }`) and not only whitespace.
pub(crate) fn pending_descriptor(pending: &str) -> &str {
    if pending.trim().is_empty() {
        ""
    } else {
        pending
    }
}

#[cfg(test)]
mod tests {
    use super::{AtRuleBlocks, pending_descriptor};

    #[test]
    fn closing_a_nested_block_restores_its_parent() {
        let mut blocks = AtRuleBlocks::default();
        assert_eq!(blocks.depth(), 0);
        blocks.open(1);
        blocks.open(2);
        assert_eq!(blocks.depth(), 2);
        blocks.close_to(2);
        assert_eq!(blocks.depth(), 2);
        blocks.close_to(1);
        assert_eq!(blocks.depth(), 1);
        blocks.close_to(0);
        assert_eq!(blocks.depth(), 0);
    }

    #[test]
    fn only_blank_text_is_not_a_descriptor() {
        assert_eq!(pending_descriptor(" \n "), "");
        assert_eq!(pending_descriptor(" margin: 1in "), " margin: 1in ");
    }
}
