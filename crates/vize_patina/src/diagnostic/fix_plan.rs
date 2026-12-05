//! Borrowed lint replacements checked against the caller's authored snapshot.

use vize_l0::SmallVec;
#[cfg(test)]
use vize_l0::Span;
use vize_l1::edit::{EditError, EditSet, SpanEdit, VersionedSource};

use super::{Fix, TextEdit};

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
