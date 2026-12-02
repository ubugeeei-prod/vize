//! Select diagnostic edits in their reporting order for one retained document.
//! Selection follows the CLI and NAPI policy. Publication and application go
//! through the same versioned EditSet as other authored edits.

use super::{EditError, EditSet, SpanEdit, VersionedSource};
use vize_l0::{SmallVec, Span, String};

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
        let mut valid = checked_edits(self, candidates);
        let Some(first) = valid.next() else {
            return Ok(None);
        };
        SelectedEdits::from_first(self, first, valid).map(Some)
    }
}

/// Validate before retaining any per-edit snapshot metadata.
#[inline]
fn checked_edits<'source, 'replacement, K: Copy + Eq>(
    snapshot: VersionedSource<'source, K>,
    candidates: impl IntoIterator<Item = (Span, &'replacement str)>,
) -> impl Iterator<Item = SpanEdit<'source, 'replacement, K>> {
    let mut candidates = candidates.into_iter();
    core::iter::from_fn(move || {
        for (span, replacement) in candidates.by_ref() {
            if snapshot.root.contains_span(span) {
                return Some(SpanEdit {
                    snapshot,
                    span,
                    replacement,
                });
            }
        }
        None
    })
}

impl<'source, K: Copy + Eq> VersionedSource<'source, K> {
    /// Select diagnostic edits and apply them without retaining an owned batch.
    ///
    /// The caller can discover the first candidate before constructing a source
    /// snapshot. Its remaining iterator continues directly, without prepending
    /// an iterator adapter. Invalid first candidates are dropped as usual.
    /// Up to four valid edits remain on fixed stack slices. Larger batches use
    /// the same owned selector as publication. Every path applies an EditSet
    /// against the supplied current host snapshot.
    #[inline(always)]
    pub fn apply_selected_edits<'replacement>(
        self,
        first: (Span, &'replacement str),
        rest: impl IntoIterator<Item = (Span, &'replacement str)>,
        current: VersionedSource<'_, K>,
    ) -> Result<Option<String>, EditError> {
        let mut valid = checked_edits(self, rest);
        let (span, replacement) = first;
        let first = if self.root.contains_span(span) {
            SpanEdit {
                snapshot: self,
                span,
                replacement,
            }
        } else {
            let Some(first) = valid.next() else {
                return Ok(None);
            };
            first
        };
        let Some(second) = valid.next() else {
            return apply_small(self, &[first], current).map(Some);
        };
        let Some(third) = valid.next() else {
            // A strict comparison preserves reporting order for equal keys.
            let (first, second) =
                if (second.span.start, second.span.end) < (first.span.start, first.span.end) {
                    (second, first)
                } else {
                    (first, second)
                };
            if second.span.start < first.span.end {
                return apply_small(self, &[first], current).map(Some);
            }
            return apply_small(self, &[first, second], current).map(Some);
        };
        apply_three_or_more(self, first, second, third, valid, current).map(Some)
    }
}

// Keep the three/four-edit arrays and owned continuation outside the one/two
// entry's generated frame. This is still the same selector and EditSet applier.
#[inline(never)]
fn apply_three_or_more<'source, 'replacement, K: Copy + Eq>(
    snapshot: VersionedSource<'source, K>,
    first: SpanEdit<'source, 'replacement, K>,
    second: SpanEdit<'source, 'replacement, K>,
    third: SpanEdit<'source, 'replacement, K>,
    mut rest: impl Iterator<Item = SpanEdit<'source, 'replacement, K>>,
    current: VersionedSource<'_, K>,
) -> Result<String, EditError> {
    let Some(fourth) = rest.next() else {
        return apply_fixed(snapshot, [first, second, third], current);
    };
    let Some(fifth) = rest.next() else {
        return apply_fixed(snapshot, [first, second, third, fourth], current);
    };
    let rest = [second, third, fourth, fifth].into_iter().chain(rest);
    let selected = SelectedEdits::from_first(snapshot, first, rest)?;
    selected.as_edit_set().apply(current)
}

#[inline]
fn apply_fixed<'source, 'replacement, K: Copy + Eq, const N: usize>(
    snapshot: VersionedSource<'source, K>,
    mut edits: [SpanEdit<'source, 'replacement, K>; N],
    current: VersionedSource<'_, K>,
) -> Result<String, EditError> {
    edits.sort_by_key(|edit| (edit.span.start, edit.span.end));
    let mut retained = 0;
    let mut last_end = 0;
    for index in 0..N {
        let edit = *edits.get(index).ok_or(EditError::InvalidRange)?;
        if edit.span.start < last_end {
            continue;
        }
        last_end = edit.span.end;
        *edits.get_mut(retained).ok_or(EditError::InvalidRange)? = edit;
        retained += 1;
    }
    let edits = edits.get(..retained).ok_or(EditError::InvalidRange)?;
    apply_selected_slice(snapshot, edits, current)
}

/// The caller has checked these fixed-size spans and retained only disjoint
/// edits, with ordered duplicate insertions allowed by diagnostic selection.
#[inline]
fn apply_small<'source, 'replacement, K: Copy + Eq, const N: usize>(
    snapshot: VersionedSource<'source, K>,
    edits: &[SpanEdit<'source, 'replacement, K>; N],
    current: VersionedSource<'_, K>,
) -> Result<String, EditError> {
    apply_selected_slice(snapshot, edits, current)
}

// The fixed one/two wrappers retain their separate const-length specialization.
#[inline(always)]
fn apply_selected_slice<'source, 'replacement, K: Copy + Eq>(
    snapshot: VersionedSource<'source, K>,
    edits: &[SpanEdit<'source, 'replacement, K>],
    current: VersionedSource<'_, K>,
) -> Result<String, EditError> {
    let removed: usize = edits
        .iter()
        .map(|edit| (edit.span.end - edit.span.start) as usize)
        .sum();
    let added = edits.iter().try_fold(0usize, |length, edit| {
        length.checked_add(edit.replacement.len())
    });
    let output_len = added
        .and_then(|n| (snapshot.root.source().len() - removed).checked_add(n))
        .filter(|length| *length <= u32::MAX as usize)
        .ok_or(EditError::OutputTooLarge)?;
    EditSet {
        snapshot,
        edits,
        output_len,
    }
    .apply(current)
}

impl<'source, 'replacement, K: Copy + Eq> SelectedEdits<'source, 'replacement, K> {
    #[inline]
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
    #[inline]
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
