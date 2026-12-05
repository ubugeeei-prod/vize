//! Plain owned replacements and their checked source-relative plan adapter.

use super::{EditError, EditSet, SpanEdit, VersionedSource};
use serde::Serialize;
use vize_l0::{SmallVec, Span, String};

/// A text edit for auto-fixing a diagnostic.
///
/// Represents a single text replacement in the source code.
#[derive(Debug, Clone, Serialize)]
pub struct TextEdit {
    /// Start byte offset.
    pub start: u32,
    /// End byte offset.
    pub end: u32,
    /// Replacement text.
    pub new_text: String,
}

impl TextEdit {
    /// Create a new text edit.
    #[inline]
    pub fn new(start: u32, end: u32, new_text: impl Into<String>) -> Self {
        Self {
            start,
            end,
            new_text: new_text.into(),
        }
    }

    /// Create an insertion edit.
    #[inline]
    pub fn insert(offset: u32, text: impl Into<String>) -> Self {
        Self::new(offset, offset, text)
    }

    /// Create a deletion edit.
    #[inline]
    pub fn delete(start: u32, end: u32) -> Self {
        Self::new(start, end, "")
    }

    /// Create a replacement edit.
    #[inline]
    pub fn replace(start: u32, end: u32, text: impl Into<String>) -> Self {
        Self::new(start, end, text)
    }
}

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

#[cfg(test)]
mod tests {
    use super::TextEdit;
    use alloc::format;

    #[test]
    fn constructors_preserve_offsets_and_replacement_bytes() {
        for (edit, start, end, replacement) in [
            (TextEdit::new(8, 3, "α🙂"), 8, 3, "α🙂"),
            (TextEdit::insert(7, "!"), 7, 7, "!"),
            (TextEdit::delete(2, 5), 2, 5, ""),
            (TextEdit::replace(1, 4, "new"), 1, 4, "new"),
        ] {
            assert_eq!(
                (edit.start, edit.end, edit.new_text.as_str()),
                (start, end, replacement)
            );
        }
    }

    #[test]
    fn serialize_keeps_the_existing_field_names_order_and_escaping() {
        let edit = TextEdit {
            start: 2,
            end: 5,
            new_text: "α\n\"".into(),
        };
        assert_eq!(
            serde_json::to_string(&edit).unwrap(),
            r#"{"start":2,"end":5,"new_text":"α\n\""}"#
        );
    }

    #[test]
    fn clone_keeps_independent_owned_bytes_and_debug_shape() {
        let mut edit = TextEdit::new(
            2,
            5,
            "replacement long enough to occupy owned backing storage",
        );
        let clone = edit.clone();
        edit.new_text.push('!');
        assert_eq!(
            clone.new_text,
            "replacement long enough to occupy owned backing storage"
        );
        assert_eq!(
            format!("{clone:?}"),
            "TextEdit { start: 2, end: 5, new_text: \"replacement long enough to occupy owned backing storage\" }"
        );
    }
}
