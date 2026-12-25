//! Borrowed lint replacements checked against the caller's authored snapshot.

use vize_ir_l1::edit::{EditError, EditSet, SpanEdit, VersionedSource};
use vize_shared_lib::{SmallVec, Span};

use super::{Fix, TextEdit};

impl TextEdit {
    /// Prepare body-relative edits against the host's actual source snapshot.
    ///
    /// `body` is the original, undecoded lint input at `body_start` in that
    /// snapshot. Its complete bytes must match the corresponding source slice.
    /// The caller must still retain the diagnostic's producer association;
    /// equal text alone cannot authenticate where a diagnostic was produced.
    /// Replacements borrow `edits`, and the returned set borrows `scratch`.
    /// Input order is preserved: unordered or overlapping edits are refused.
    ///
    /// `scratch` keeps four edits inline and grows without an edit-count limit.
    /// It is cleared before preparation and may retain a checked prefix on
    /// refusal. The authored source is never changed. Before publishing or
    /// applying the plan, the host must check its current snapshot through
    /// [`EditSet::check_current`] or [`EditSet::apply`] under its usual document
    /// synchronization. This function never creates a host identity or version.
    #[inline]
    pub fn checked_plan<'edits, 'source, 'replacement, K: Copy + Eq>(
        snapshot: VersionedSource<'source, K>,
        body: &str,
        body_start: usize,
        edits: &'replacement [Self],
        scratch: &'edits mut SmallVec<[SpanEdit<'source, 'replacement, K>; 4]>,
    ) -> Result<EditSet<'edits, 'source, 'replacement, K>, EditError> {
        scratch.clear();
        let body_end = body_start
            .checked_add(body.len())
            .ok_or(EditError::InvalidRange)?;
        let original = snapshot
            .root()
            .source()
            .get(body_start..body_end)
            .ok_or(EditError::InvalidRange)?;
        if !core::ptr::eq(original, body) && original != body {
            return Err(EditError::SourceMismatch);
        }
        for edit in edits {
            let start = body_start
                .checked_add(edit.start as usize)
                .and_then(|start| u32::try_from(start).ok())
                .ok_or(EditError::InvalidRange)?;
            let end = body_start
                .checked_add(edit.end as usize)
                .and_then(|end| u32::try_from(end).ok())
                .ok_or(EditError::InvalidRange)?;
            if edit.end as usize > body.len() {
                return Err(EditError::InvalidRange);
            }
            let checked = snapshot.edit(Span::new(start, end), edit.new_text.as_str())?;
            // Do not allocate for an invalid first edit. Existing scratch
            // capacity can be reused, and allocation failure remains a refusal.
            if scratch.len() == scratch.capacity() {
                scratch
                    .try_reserve(1)
                    .map_err(|_| EditError::AllocationFailed)?;
            }
            scratch.push(checked);
        }
        EditSet::new(snapshot, scratch.as_slice())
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
        body: &str,
        body_start: usize,
        scratch: &'edits mut SmallVec<[SpanEdit<'source, 'replacement, K>; 4]>,
    ) -> Result<EditSet<'edits, 'source, 'replacement, K>, EditError> {
        TextEdit::checked_plan(snapshot, body, body_start, &self.edits, scratch)
    }
}

#[cfg(test)]
mod tests;
