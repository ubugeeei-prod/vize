//! Neutral storage for expanded rules whose final CSS selector permits scoping.

use super::{ExpandedRules, Property, RuleRun, ScopeAtSelectorEnd, sealed};
use alloc::vec::Vec;
use vize_l0::{SourceBlock, Span};

#[derive(Debug)]
/// Validated rules have no public mutable builder or unchecked constructor.
///
/// ```compile_fail
/// use vize_l2::style::EndScopedRuleProgram;
/// fn replace(program: &mut EndScopedRuleProgram<'_>) {
///     program.runs.clear();
/// }
/// ```
pub struct EndScopedRuleProgram<'a> {
    block: SourceBlock<'a>,
    runs: Vec<RuleRun<'a>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EndScopedRuleIssue {
    Selector(Span),
    Provenance(Span),
}

impl<'a> EndScopedRuleProgram<'a> {
    /// Check finalized neutral CSS selectors and original range ownership.
    /// No original input grammar or language selection is available here.
    pub fn new(block: SourceBlock<'a>, runs: Vec<RuleRun<'a>>) -> Result<Self, EndScopedRuleIssue> {
        for run in &runs {
            let mut compounds = run.selector.split_ascii_whitespace().peekable();
            if compounds.peek().is_none() || !compounds.all(simple_compound) {
                return Err(EndScopedRuleIssue::Selector(run.selector_span));
            }
            if !block.contains_block_span(run.selector_span) {
                return Err(EndScopedRuleIssue::Provenance(run.selector_span));
            }
            for property in &run.declarations {
                if !block.contains_block_span(property.name_span)
                    || property.name_span.slice(block.root_source()) != property.name
                {
                    return Err(EndScopedRuleIssue::Provenance(property.name_span));
                }
                if !block.contains_block_span(property.value_span) {
                    return Err(EndScopedRuleIssue::Provenance(property.value_span));
                }
            }
        }
        Ok(Self { block, runs })
    }

    pub fn block(&self) -> SourceBlock<'a> {
        self.block
    }

    pub fn runs(&self) -> &[RuleRun<'a>] {
        &self.runs
    }
}

// This validates the emitted CSS suffix contract, independently of any input
// dialect. Pseudo selectors, escapes, lists and combinators remain unproven.
fn simple_compound(selector: &str) -> bool {
    let mut atoms = selector.split('.');
    let Some(tag) = atoms.next() else {
        return false;
    };
    if !tag.is_empty() && !identifier(tag) {
        return false;
    }
    let mut classes = atoms.peekable();
    (!tag.is_empty() || classes.peek().is_some()) && classes.all(identifier)
}

fn identifier(text: &str) -> bool {
    let mut bytes = text.bytes();
    bytes
        .next()
        .is_some_and(|byte| byte.is_ascii_alphabetic() || byte == b'_')
        && bytes.all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
}

impl<'a> ExpandedRules<'a> for EndScopedRuleProgram<'a> {
    fn runs(&self) -> &[RuleRun<'a>] {
        self.runs()
    }

    fn value_links(&self) -> impl FnMut(&Property<'a>) -> Option<Span> {
        |property| Some(property.value_span)
    }
}

impl sealed::ScopeAtSelectorEnd for EndScopedRuleProgram<'_> {}
impl<'a> ScopeAtSelectorEnd<'a> for EndScopedRuleProgram<'a> {}
