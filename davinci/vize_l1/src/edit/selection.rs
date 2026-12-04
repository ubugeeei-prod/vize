//! Select diagnostic edits in their reporting order for one retained document.
//! Selection follows the CLI and NAPI policy. Publication and application go
//! through the same versioned EditSet as other authored edits.

use super::{EditError, EditSet, SpanEdit, VersionedSource};
use vize_l0::{SmallVec, Span};

/// Selected edits in byte order. Borrow the set for either publication or
/// one-pass application against the host's current version.
pub struct SelectedEdits<'source, 'replacement, K> {
    snapshot: VersionedSource<'source, K>,
    edits: SmallVec<[SpanEdit<'source, 'replacement, K>; 2]>,
    output_len: usize,
}

// Keep admission at the iterator's call site. The standard FilterMap over the
// host's candidate chain can outline find_map and move a full SpanEdit across
// that call even when the host immediately applies the checked set.
struct CheckedCandidates<'source, K, I> {
    snapshot: VersionedSource<'source, K>,
    candidates: I,
}

impl<'source, 'replacement, K: Copy + Eq, I> Iterator for CheckedCandidates<'source, K, I>
where
    I: Iterator<Item = (Span, &'replacement str)>,
{
    type Item = SpanEdit<'source, 'replacement, K>;

    #[inline(always)]
    fn next(&mut self) -> Option<Self::Item> {
        loop {
            let (span, replacement) = self.candidates.next()?;
            if self.snapshot.root.contains_span(span) {
                return Some(SpanEdit {
                    snapshot: self.snapshot,
                    span,
                    replacement,
                });
            }
        }
    }

    #[inline]
    fn size_hint(&self) -> (usize, Option<usize>) {
        (0, self.candidates.size_hint().1)
    }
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
        let mut valid = self.valid_edits(candidates);
        let Some(first) = valid.next() else {
            return Ok(None);
        };
        SelectedEdits::from_first(self, first, valid).map(Some)
    }

    /// Use the same checked selection without moving its inline storage out of
    /// this call. The borrowed set cannot escape the callback. Publication or
    /// application must still check the host's current snapshot as usual.
    #[inline]
    pub fn with_selected_edits<'replacement, R>(
        self,
        candidates: impl IntoIterator<Item = (Span, &'replacement str)>,
        consume: impl for<'edits> FnOnce(
            EditSet<'edits, 'source, 'replacement, K>,
        ) -> Result<R, EditError>,
    ) -> Result<Option<R>, EditError> {
        let mut valid = self.valid_edits(candidates);
        let Some(first) = valid.next() else {
            return Ok(None);
        };
        let Some(mut second) = valid.next() else {
            // Keep the actual checked edit in place. Returning an owning
            // SmallVec would move its complete inline snapshot storage.
            return consume(small_edit_set(self, &[first])?).map(Some);
        };
        let Some(third) = valid.next() else {
            let mut first = first;
            let count = order_pair(&mut first, &mut second);
            let edits = [first, second];
            let selected = edits.get(..count).ok_or(EditError::InvalidRange)?;
            return consume(small_edit_set(self, selected)?).map(Some);
        };
        SelectedEdits::with_many(
            self,
            first,
            second,
            core::iter::once(third).chain(valid),
            |selected| consume(selected.as_edit_set()),
        )
        .map(Some)
    }

    #[inline]
    fn valid_edits<'replacement>(
        self,
        candidates: impl IntoIterator<Item = (Span, &'replacement str)>,
    ) -> impl Iterator<Item = SpanEdit<'source, 'replacement, K>> {
        CheckedCandidates {
            snapshot: self,
            candidates: candidates.into_iter(),
        }
    }
}

impl<'source, 'replacement, K: Copy + Eq> SelectedEdits<'source, 'replacement, K> {
    #[inline]
    fn from_first(
        snapshot: VersionedSource<'source, K>,
        mut first: SpanEdit<'source, 'replacement, K>,
        mut rest: impl Iterator<Item = SpanEdit<'source, 'replacement, K>>,
    ) -> Result<Self, EditError> {
        let Some(mut second) = rest.next() else {
            let removed = (first.span.end - first.span.start) as usize;
            let added = Some(first.replacement.len());
            let mut edits = SmallVec::new();
            edits.push(first);
            return Self::finish(snapshot, edits, removed, added);
        };
        let Some(third) = rest.next() else {
            let count = order_pair(&mut first, &mut second);
            let mut removed = (first.span.end - first.span.start) as usize;
            let mut added = Some(first.replacement.len());
            let mut edits = SmallVec::new();
            edits.push(first);
            if count == 2 {
                removed += (second.span.end - second.span.start) as usize;
                added = added.and_then(|len| len.checked_add(second.replacement.len()));
                edits.push(second);
            }
            return Self::finish(snapshot, edits, removed, added);
        };
        Self::from_many(snapshot, first, second, core::iter::once(third).chain(rest))
    }

    fn from_many(
        snapshot: VersionedSource<'source, K>,
        first: SpanEdit<'source, 'replacement, K>,
        second: SpanEdit<'source, 'replacement, K>,
        rest: impl Iterator<Item = SpanEdit<'source, 'replacement, K>>,
    ) -> Result<Self, EditError> {
        Self::with_many(snapshot, first, second, rest, Ok)
    }

    // Keep the selected inline storage in its actual builder's frame until the
    // consumer finishes. The owning API can still return the same checked set.
    fn with_many<R>(
        snapshot: VersionedSource<'source, K>,
        first: SpanEdit<'source, 'replacement, K>,
        second: SpanEdit<'source, 'replacement, K>,
        rest: impl Iterator<Item = SpanEdit<'source, 'replacement, K>>,
        consume: impl FnOnce(Self) -> Result<R, EditError>,
    ) -> Result<R, EditError> {
        let mut edits = SmallVec::<[SpanEdit<'source, 'replacement, K>; 2]>::new();
        edits.push(first);
        edits.push(second);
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
        consume(Self::finish(snapshot, edits, removed, added)?)
    }

    #[inline]
    fn finish(
        snapshot: VersionedSource<'source, K>,
        edits: SmallVec<[SpanEdit<'source, 'replacement, K>; 2]>,
        removed: usize,
        added: Option<usize>,
    ) -> Result<Self, EditError> {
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
    #[inline]
    pub fn as_edit_set(&self) -> EditSet<'_, 'source, 'replacement, K> {
        EditSet {
            snapshot: self.snapshot,
            edits: &self.edits,
            output_len: self.output_len,
        }
    }
}

// Both owning and borrowed selection use the same stable two-edit policy.
#[inline]
fn order_pair<'source, 'replacement, K>(
    first: &mut SpanEdit<'source, 'replacement, K>,
    second: &mut SpanEdit<'source, 'replacement, K>,
) -> usize {
    // A strict comparison retains reporting order for equal ranges,
    // including multiple insertions at the same offset.
    if (second.span.start, second.span.end) < (first.span.start, first.span.end) {
        core::mem::swap(first, second);
    }
    if second.span.start >= first.span.end {
        2
    } else {
        1
    }
}

// Only reached with the private, already checked and ordered stack edits.
// The public EditSet keeps the same current-host check on application.
#[inline]
fn small_edit_set<'edits, 'source, 'replacement, K: Copy + Eq>(
    snapshot: VersionedSource<'source, K>,
    edits: &'edits [SpanEdit<'source, 'replacement, K>],
) -> Result<EditSet<'edits, 'source, 'replacement, K>, EditError> {
    let removed = edits
        .iter()
        .map(|edit| (edit.span.end - edit.span.start) as usize)
        .sum::<usize>();
    let added = edits
        .iter()
        .try_fold(0usize, |len, edit| len.checked_add(edit.replacement.len()));
    let output_len = added
        .and_then(|len| (snapshot.root.source().len() - removed).checked_add(len))
        .ok_or(EditError::OutputTooLarge)?;
    if output_len > u32::MAX as usize {
        return Err(EditError::OutputTooLarge);
    }
    Ok(EditSet {
        snapshot,
        edits,
        output_len,
    })
}

#[cfg(test)]
mod tests;
