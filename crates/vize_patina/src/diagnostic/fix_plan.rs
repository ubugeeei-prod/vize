//! Borrowed lint replacements checked against the caller's authored snapshot.

use vize_l0::Span;
use vize_l1::edit::{EditError, EditSet, SpanEdit, VersionedSource};

use super::{Fix, TextEdit};

impl TextEdit {
    /// Prepare body-relative edits against the host's actual source snapshot.
    ///
    /// `body` is the original, undecoded body range in that snapshot. The caller
    /// must retain the association between the lint input and this range; a
    /// range alone cannot authenticate where a diagnostic was produced.
    /// Replacements borrow `edits`, and the returned set borrows `scratch`.
    /// Input order is preserved: unordered or overlapping edits are refused.
    ///
    /// `scratch` is cleared before preparation and may retain a checked prefix
    /// on refusal. The authored source is never changed. Before publishing or
    /// applying the plan, the host must check its current snapshot through
    /// [`EditSet::check_current`] or [`EditSet::apply`] under its usual document
    /// synchronization. This function never creates a host identity or version.
    pub fn checked_plan<'edits, 'source, 'replacement, K: Copy + Eq>(
        snapshot: VersionedSource<'source, K>,
        body: Span,
        edits: &'replacement [Self],
        scratch: &'edits mut Vec<SpanEdit<'source, 'replacement, K>>,
    ) -> Result<EditSet<'edits, 'source, 'replacement, K>, EditError> {
        scratch.clear();
        // Validate the original body even when there are no replacements.
        snapshot.edit(body, "")?;
        let body_len = body
            .end
            .checked_sub(body.start)
            .ok_or(EditError::InvalidRange)?;
        scratch
            .try_reserve(edits.len())
            .map_err(|_| EditError::AllocationFailed)?;
        for edit in edits {
            if edit.end > body_len {
                return Err(EditError::InvalidRange);
            }
            let start = body
                .start
                .checked_add(edit.start)
                .ok_or(EditError::InvalidRange)?;
            let end = body
                .start
                .checked_add(edit.end)
                .ok_or(EditError::InvalidRange)?;
            scratch.push(snapshot.edit(Span::new(start, end), edit.new_text.as_str())?);
        }
        EditSet::new(snapshot, scratch)
    }
}

impl Fix {
    /// Prepare this fix against the caller's original body and host snapshot.
    ///
    /// See [`TextEdit::checked_plan`] for source ownership, scratch storage and
    /// the required current-snapshot check before publication or application.
    pub fn checked_plan<'edits, 'source, 'replacement, K: Copy + Eq>(
        &'replacement self,
        snapshot: VersionedSource<'source, K>,
        body: Span,
        scratch: &'edits mut Vec<SpanEdit<'source, 'replacement, K>>,
    ) -> Result<EditSet<'edits, 'source, 'replacement, K>, EditError> {
        TextEdit::checked_plan(snapshot, body, &self.edits, scratch)
    }
}

#[cfg(test)]
mod tests;
