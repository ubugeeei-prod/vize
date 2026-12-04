//! Positions in the retained immutable rule slice, independent of registry rank.

use super::{MarkupContext, MarkupRules, RankedMarkupRule};
use crate::ir::ByteRange;
use vize_l0::SmallVec;

const INLINE_DIRECTIVES: usize = 16;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(super) enum DirectiveIndexError {
    Unrepresentable(u32),
    Missing(usize),
}

impl core::fmt::Display for DirectiveIndexError {
    fn fmt(&self, formatter: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        match self {
            Self::Unrepresentable(position) => {
                write!(
                    formatter,
                    "position {position} cannot be represented on this target"
                )
            }
            Self::Missing(position) => {
                write!(
                    formatter,
                    "position {position} is outside the retained rule slice"
                )
            }
        }
    }
}

pub(super) enum DirectiveIndices {
    Narrow(SmallVec<[u32; INLINE_DIRECTIVES]>),
    Wide(Vec<usize>),
    Invalid(DirectiveIndexError),
}

impl DirectiveIndices {
    pub(super) fn new() -> Self {
        Self::Narrow(SmallVec::new())
    }

    pub(super) fn is_empty(&self) -> bool {
        match self {
            Self::Narrow(indices) => indices.is_empty(),
            Self::Wide(indices) => indices.is_empty(),
            Self::Invalid(_) => false,
        }
    }

    pub(super) fn push(&mut self, position: usize) {
        match self {
            Self::Narrow(indices) => {
                if indices.len() < INLINE_DIRECTIVES
                    && let Ok(narrow) = u32::try_from(position)
                {
                    indices.push(narrow);
                    return;
                }
                // Promote before a narrow spill. No rule count or position is
                // rejected, and no pointer refers into the movable batch.
                let mut wide = Vec::with_capacity(INLINE_DIRECTIVES * 2);
                for &narrow in indices.iter() {
                    match usize::try_from(narrow) {
                        Ok(previous) => wide.push(previous),
                        Err(_) => {
                            *self = Self::Invalid(DirectiveIndexError::Unrepresentable(narrow));
                            return;
                        }
                    }
                }
                wide.push(position);
                *self = Self::Wide(wide);
            }
            Self::Wide(indices) => indices.push(position),
            Self::Invalid(_) => {}
        }
    }

    pub(super) fn positions(&self) -> DirectivePositions<'_> {
        match self {
            Self::Narrow(indices) => DirectivePositions::Narrow(indices.iter()),
            Self::Wide(indices) => DirectivePositions::Wide(indices.iter()),
            Self::Invalid(error) => DirectivePositions::Invalid(Some(*error)),
        }
    }
}

pub(super) enum DirectivePositions<'a> {
    Narrow(std::slice::Iter<'a, u32>),
    Wide(std::slice::Iter<'a, usize>),
    Invalid(Option<DirectiveIndexError>),
}

impl Iterator for DirectivePositions<'_> {
    type Item = Result<usize, DirectiveIndexError>;

    fn next(&mut self) -> Option<Self::Item> {
        match self {
            Self::Narrow(indices) => indices.next().map(|&position| {
                usize::try_from(position)
                    .map_err(|_| DirectiveIndexError::Unrepresentable(position))
            }),
            Self::Wide(indices) => indices.next().copied().map(Ok),
            Self::Invalid(error) => error.take().map(Err),
        }
    }
}

impl<'r> MarkupRules<'r> {
    /// Whether no rule is selected.
    #[inline]
    pub fn is_empty(&self) -> bool {
        self.rules.is_empty()
    }

    pub(super) fn each_directive<'a>(
        &self,
        ctx: &mut MarkupContext<'_, 'a>,
        range: ByteRange,
        mut hook: impl FnMut(&RankedMarkupRule<'r>, &mut MarkupContext<'_, 'a>),
    ) {
        for position in self.directives.positions() {
            let resolved = position.and_then(|position| {
                self.rules
                    .get(position)
                    .ok_or(DirectiveIndexError::Missing(position))
            });
            let entry = match resolved {
                Ok(entry) => entry,
                Err(error) => {
                    ctx.lint()
                        .report_operational(crate::diagnostic::LintDiagnostic::error(
                            "internal/markup-rule-index",
                            vize_l0::cstr!("An internal markup rule position is invalid: {error}"),
                            range.start,
                            range.end,
                        ));
                    return;
                }
            };
            ctx.lint().set_callback_rule(entry.rank);
            ctx.lint().current_rule = entry.name;
            hook(entry, ctx);
        }
    }
}

#[cfg(test)]
mod tests;
