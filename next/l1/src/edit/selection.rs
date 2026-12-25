//! Select diagnostic edits in their reporting order for one retained document.
//! Selection follows the CLI and NAPI policy. Publication and application go
//! through the same versioned EditSet as other authored edits.

use super::{EditError, EditSet, SpanEdit, VersionedSource};
use vize_shared_lib::{SmallVec, Span, String};

/// Selected edits in byte order. Borrow the set for either publication or
/// one-pass application against the host's current version.
pub struct SelectedEdits<'source, 'replacement, K> {
    snapshot: VersionedSource<'source, K>,
    edits: SmallVec<[SpanEdit<'source, 'replacement, K>; 2]>,
    output_len: usize,
}

impl<'source, K: Copy + Eq> VersionedSource<'source, K> {
    /// Drop invalid authored ranges, sort by (start, end) while preserving
    /// diagnostic order for ties, and keep the first nonoverlapping edits.
    /// Multiple insertions at one offset retain their original order. When no
    /// candidate has a usable range, there is no batch to publish or apply.
    #[inline]
    pub fn select_edits<'replacement>(
        self,
        candidates: impl IntoIterator<Item = (Span, &'replacement str)>,
    ) -> Result<Option<SelectedEdits<'source, 'replacement, K>>, EditError> {
        let mut valid = candidates.into_iter().filter_map(|(span, replacement)| {
            self.root.contains_span(span).then_some(SpanEdit {
                snapshot: self,
                span,
                replacement,
            })
        });
        let Some(first) = valid.next() else {
            return Ok(None);
        };
        SelectedEdits::from_first(self, first, valid).map(Some)
    }
}

impl<K: Copy + Eq> VersionedSource<'_, K> {
    /// Select with the [`Self::select_edits`] policy and apply the result to
    /// this snapshot, after checking that `current` is still this snapshot.
    /// `Ok(None)` means no candidate had a usable range.
    ///
    /// Candidates that already arrive in (start, end) order are measured in a
    /// first pass and written in a second, so they are never buffered. Other
    /// batches buffer only spans and borrowed replacements before a stable
    /// sort. Either way the output is allocated once at its exact length.
    pub fn apply_selected_edits<'replacement, I>(
        self,
        current: VersionedSource<'_, K>,
        candidates: I,
    ) -> Result<Option<String>, EditError>
    where
        I: IntoIterator<Item = (Span, &'replacement str)>,
        I::IntoIter: Clone,
    {
        self.check(current)?;
        let candidates = candidates.into_iter();
        let mut measure = SelectionLength::default();
        let mut previous = (0, 0);
        let mut any = false;
        let mut ordered = true;
        for (span, replacement) in candidates.clone() {
            if !self.root.contains_span(span) {
                continue;
            }
            any = true;
            if (span.start, span.end) < previous {
                ordered = false;
                break;
            }
            previous = (span.start, span.end);
            measure.keep(span, replacement)?;
        }
        if !any {
            return Ok(None);
        }
        if ordered {
            let valid = candidates.filter(|(span, _)| self.root.contains_span(*span));
            return self.emit(measure, valid).map(Some);
        }
        let mut edits = SmallVec::<[(Span, &'replacement str); 4]>::new();
        for (span, replacement) in candidates {
            if self.root.contains_span(span) {
                edits
                    .try_reserve(1)
                    .map_err(|_| EditError::AllocationFailed)?;
                edits.push((span, replacement));
            }
        }
        // Stable: equal ranges keep their reporting order.
        edits.sort_by_key(|(span, _)| (span.start, span.end));
        let mut measure = SelectionLength::default();
        for &(span, replacement) in &edits {
            measure.keep(span, replacement)?;
        }
        self.emit(measure, edits.iter().copied()).map(Some)
    }

    /// Write ordered, valid edits, skipping each one that overlaps a kept edit.
    fn emit<'replacement>(
        self,
        measure: SelectionLength,
        edits: impl Iterator<Item = (Span, &'replacement str)>,
    ) -> Result<String, EditError> {
        let source = self.root.source();
        let output_len = (source.len() - measure.removed)
            .checked_add(measure.added)
            .ok_or(EditError::OutputTooLarge)?;
        if output_len > u32::MAX as usize {
            return Err(EditError::OutputTooLarge);
        }
        let mut output =
            String::try_with_capacity(output_len).map_err(|_| EditError::AllocationFailed)?;
        let mut cursor = 0usize;
        let mut last_end = 0;
        for (span, replacement) in edits {
            if span.start < last_end {
                continue;
            }
            last_end = span.end;
            let start = span.start as usize;
            if cursor < start {
                output.push_str(source.get(cursor..start).ok_or(EditError::InvalidRange)?);
            }
            output.push_str(replacement);
            cursor = span.end as usize;
        }
        output.push_str(source.get(cursor..).ok_or(EditError::InvalidRange)?);
        Ok(output)
    }
}

/// Bytes removed and added by the kept edits of one ordered batch.
#[derive(Default)]
struct SelectionLength {
    last_end: u32,
    removed: usize,
    added: usize,
}

impl SelectionLength {
    fn keep(&mut self, span: Span, replacement: &str) -> Result<(), EditError> {
        if span.start < self.last_end {
            return Ok(());
        }
        self.last_end = span.end;
        // Kept ranges are disjoint, so removed bytes never exceed the source.
        self.removed += (span.end - span.start) as usize;
        self.added = self
            .added
            .checked_add(replacement.len())
            .ok_or(EditError::OutputTooLarge)?;
        Ok(())
    }
}

impl<'source, 'replacement, K: Copy + Eq> SelectedEdits<'source, 'replacement, K> {
    fn from_first(
        snapshot: VersionedSource<'source, K>,
        first: SpanEdit<'source, 'replacement, K>,
        rest: impl Iterator<Item = SpanEdit<'source, 'replacement, K>>,
    ) -> Result<Self, EditError> {
        let mut edits = SmallVec::<[SpanEdit<'source, 'replacement, K>; 2]>::new();
        edits.push(first);
        for edit in rest {
            edits
                .try_reserve(1)
                .map_err(|_| EditError::AllocationFailed)?;
            edits.push(edit);
        }
        edits.sort_by_key(|edit| (edit.span.start, edit.span.end));
        let mut last_end = 0;
        let mut removed = 0;
        let mut added = Some(0usize);
        edits.retain(|edit| {
            if edit.span.start < last_end {
                return false;
            }
            last_end = edit.span.end;
            // Selected ranges are disjoint, so removed bytes never exceed the source.
            removed += (edit.span.end - edit.span.start) as usize;
            added = added.and_then(|len| len.checked_add(edit.replacement.len()));
            true
        });
        let output_len = added
            .and_then(|n| (snapshot.root.source().len() - removed).checked_add(n))
            .ok_or(EditError::OutputTooLarge)?;
        if output_len > u32::MAX as usize {
            return Err(EditError::OutputTooLarge);
        }
        Ok(Self {
            snapshot,
            edits,
            output_len,
        })
    }

    /// Obtain the validated view, including all ordered same-offset inserts.
    /// The host supplies its current snapshot when publishing or applying.
    #[must_use]
    pub fn as_edit_set(&self) -> EditSet<'_, 'source, 'replacement, K> {
        EditSet {
            snapshot: self.snapshot,
            edits: &self.edits,
            output_len: self.output_len,
        }
    }
}

#[cfg(test)]
mod tests;
