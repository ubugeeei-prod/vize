//! Shared admission, stable ordering, overlap and length policy.

use super::super::emission::{Entry, Replacement};
use super::super::{EditError, SpanEdit, TextEdit, VersionedSource};
use core::marker::PhantomData;
use vize_l0::{SmallVec, Span};

// Closed to these concrete immutable inputs. No downstream getter can return
// different coordinates or replacement bytes after admission.
pub(super) trait Candidate: Copy {
    fn span(self) -> Span;
}
impl Candidate for (Span, &str) {
    #[inline(always)]
    fn span(self) -> Span {
        self.0
    }
}
impl Candidate for &TextEdit {
    #[inline(always)]
    fn span(self) -> Span {
        Span::new(self.start, self.end)
    }
}

// Only this module constructs the reference, after contains_span accepts the
// actual immutable record. Its fields cannot change while the borrow is held.
#[derive(Clone, Copy)]
pub(super) struct CheckedTextEdit<'edit>(&'edit TextEdit);
impl Entry for CheckedTextEdit<'_> {
    #[inline(always)]
    fn span(&self) -> Span {
        Span::new(self.0.start, self.0.end)
    }
    #[inline(always)]
    fn replacement(&self) -> &str {
        self.0.new_text.as_str()
    }
}

pub(super) trait BuildEntry<'source, K, C: Candidate>: Entry {
    fn checked(snapshot: VersionedSource<'source, K>, candidate: C, span: Span) -> Self;
}
impl<'source, 'replacement, K: Copy> BuildEntry<'source, K, (Span, &'replacement str)>
    for SpanEdit<'source, 'replacement, K>
{
    #[inline(always)]
    fn checked(
        snapshot: VersionedSource<'source, K>,
        candidate: (Span, &'replacement str),
        span: Span,
    ) -> Self {
        Self {
            snapshot,
            span,
            replacement: candidate.1,
        }
    }
}
impl<'source, 'replacement, K> BuildEntry<'source, K, (Span, &'replacement str)>
    for Replacement<'replacement>
{
    #[inline(always)]
    fn checked(
        _: VersionedSource<'source, K>,
        candidate: (Span, &'replacement str),
        span: Span,
    ) -> Self {
        Self {
            span,
            replacement: candidate.1,
        }
    }
}
impl<'source, 'edit, K> BuildEntry<'source, K, &'edit TextEdit> for CheckedTextEdit<'edit> {
    #[inline(always)]
    fn checked(_: VersionedSource<'source, K>, candidate: &'edit TextEdit, _: Span) -> Self {
        Self(candidate)
    }
}

struct CheckedCandidates<'source, K, I, E> {
    snapshot: VersionedSource<'source, K>,
    candidates: I,
    entry: PhantomData<E>,
}
impl<'source, K: Copy + Eq, I, E> Iterator for CheckedCandidates<'source, K, I, E>
where
    I: Iterator,
    I::Item: Candidate,
    E: BuildEntry<'source, K, I::Item>,
{
    type Item = E;
    #[inline(always)]
    fn next(&mut self) -> Option<Self::Item> {
        loop {
            let candidate = self.candidates.next()?;
            let span = candidate.span();
            if self.snapshot.root.contains_span(span) {
                return Some(E::checked(self.snapshot, candidate, span));
            }
        }
    }
    #[inline]
    fn size_hint(&self) -> (usize, Option<usize>) {
        (0, self.candidates.size_hint().1)
    }
}

// Only these two sealed capacities are used. Four compact tuples occupy 96 B
// and four borrowed records 32 B on 64-bit hosts, within the existing two
// full-token payload's 128 B. Borrowing does not increase either capacity.
pub(super) trait Storage<E: Entry>: Sized {
    fn new() -> Self;
    fn push_initial(&mut self, edit: E);
    fn try_push(&mut self, edit: E) -> Result<(), EditError>;
    fn as_slice(&self) -> &[E];
    fn as_mut_slice(&mut self) -> &mut [E];
    fn truncate(&mut self, len: usize);
}
macro_rules! storage {
    ($($capacity:literal),+ $(,)?) => {$(
        impl<E: Entry> Storage<E> for SmallVec<[E; $capacity]> {
            #[inline(always)] fn new() -> Self { SmallVec::new() }
            #[inline(always)] fn push_initial(&mut self, edit: E) { self.push(edit); }
            #[inline(always)] fn try_push(&mut self, edit: E) -> Result<(), EditError> {
                // This branch has spare capacity and cannot allocate. Keeping
                // its safe push separate avoids rejoining the reserve result.
                if self.len() < self.capacity() {
                    self.push(edit);
                    return Ok(());
                }
                self.try_reserve(1).map_err(|_| EditError::AllocationFailed)?;
                self.push(edit);
                Ok(())
            }
            #[inline(always)] fn as_slice(&self) -> &[E] { SmallVec::as_slice(self) }
            #[inline(always)] fn as_mut_slice(&mut self) -> &mut [E] { SmallVec::as_mut_slice(self) }
            #[inline(always)] fn truncate(&mut self, len: usize) {
                SmallVec::truncate(self, len);
            }
        }
    )+};
}
storage!(2, 4);

// Consumers only choose ownership/borrowing. They do not repeat selection.
pub(super) trait Consume<E: Entry, S: Storage<E>, R> {
    const CLASSIFY_SINGLE_BYTE: bool = false;
    fn one(self, edit: E, output_len: usize) -> Result<R, EditError>;
    fn pair(self, edits: [E; 2], count: usize, output_len: usize) -> Result<R, EditError>;
    fn many(self, edits: S, output_len: usize, single_byte: bool) -> Result<R, EditError>;
}
pub(super) struct Borrowed<F>(pub(super) F);
impl<E: Entry, S: Storage<E>, F, R> Consume<E, S, R> for Borrowed<F>
where
    F: for<'edits> FnOnce(&'edits [E], usize) -> Result<R, EditError>,
{
    #[inline(always)]
    fn one(self, edit: E, output_len: usize) -> Result<R, EditError> {
        (self.0)(&[edit], output_len)
    }
    #[inline(always)]
    fn pair(self, edits: [E; 2], count: usize, output_len: usize) -> Result<R, EditError> {
        (self.0)(
            edits.get(..count).ok_or(EditError::InvalidRange)?,
            output_len,
        )
    }
    #[inline(always)]
    fn many(self, edits: S, output_len: usize, _: bool) -> Result<R, EditError> {
        (self.0)(edits.as_slice(), output_len)
    }
}

struct Compacted {
    kept: usize,
    removed: usize,
    added: Option<usize>,
    single_byte: bool,
}

// Entries are private, immutable and Copy. Compact the same stable sequence
// without moving the all-kept prefix or borrowing policy state into an opaque
// retain callback. A rejected entry has no destructor or observable getter.
#[inline(always)]
fn compact<E: Entry>(edits: &mut [E], classify_single_byte: bool) -> Result<Compacted, EditError> {
    let mut kept = 0;
    let mut last_end = 0;
    let mut removed = 0usize;
    let mut added = Some(0usize);
    // Before the first other accepted edit, each kept entry removes and adds
    // exactly one byte. Disjoint admitted spans bound that count by the source.
    let mut byte_prefix = classify_single_byte;
    for read in 0..edits.len() {
        let edit = edits.get(read).ok_or(EditError::InvalidRange)?;
        let span = edit.span();
        if span.start < last_end {
            continue;
        }
        last_end = span.end;
        let removed_bytes = (span.end - span.start) as usize;
        if byte_prefix {
            let replacement_len = edit.replacement().len();
            if removed_bytes != 1 || replacement_len != 1 {
                // Promote once from the exact accepted prefix into the same
                // general sums, before adding this first other edit.
                removed = kept + removed_bytes;
                added = kept.checked_add(replacement_len);
                byte_prefix = false;
            }
        } else {
            // Accepted spans are disjoint, so removed bytes cannot exceed source.
            removed += removed_bytes;
            added = added.and_then(|len| len.checked_add(edit.replacement().len()));
        }
        if kept != read {
            let edit = *edit;
            *edits.get_mut(kept).ok_or(EditError::InvalidRange)? = edit;
        }
        kept += 1;
    }
    if byte_prefix {
        removed = kept;
        added = Some(kept);
    }
    Ok(Compacted {
        kept,
        removed,
        added,
        single_byte: !classify_single_byte || byte_prefix,
    })
}

#[inline(always)]
pub(super) fn select<'source, K: Copy + Eq, E, S, F, R, C>(
    snapshot: VersionedSource<'source, K>,
    candidates: impl IntoIterator<Item = C>,
    consume: F,
) -> Result<Option<R>, EditError>
where
    C: Candidate,
    E: BuildEntry<'source, K, C>,
    S: Storage<E>,
    F: Consume<E, S, R>,
{
    let mut valid = CheckedCandidates::<_, _, E> {
        snapshot,
        candidates: candidates.into_iter(),
        entry: PhantomData,
    };
    let Some(mut first) = valid.next() else {
        return Ok(None);
    };
    let Some(mut second) = valid.next() else {
        let output_len = small_length(snapshot.root.source().len(), &[first])?;
        return consume.one(first, output_len).map(Some);
    };
    let Some(third) = valid.next() else {
        let count = order_pair(&mut first, &mut second);
        let edits = [first, second];
        let output_len = small_length(
            snapshot.root.source().len(),
            edits.get(..count).ok_or(EditError::InvalidRange)?,
        )?;
        return consume.pair(edits, count, output_len).map(Some);
    };
    let mut edits = S::new();
    // Both sealed capacities can retain these first two entries without allocation.
    edits.push_initial(first);
    edits.push_initial(second);
    for edit in core::iter::once(third).chain(valid) {
        edits.try_push(edit)?;
    }
    edits.as_mut_slice().sort_by_key(|edit| {
        let span = edit.span();
        (span.start, span.end)
    });
    let summary = compact(
        edits.as_mut_slice(),
        <F as Consume<E, S, R>>::CLASSIFY_SINGLE_BYTE,
    )?;
    edits.truncate(summary.kept);
    let output_len = finish_length(snapshot.root.source().len(), summary.removed, summary.added)?;
    consume
        .many(edits, output_len, summary.single_byte)
        .map(Some)
}

#[inline(always)]
fn order_pair<E: Entry>(first: &mut E, second: &mut E) -> usize {
    let a = first.span();
    let b = second.span();
    // Strict comparison preserves diagnostic order for equal-range insertions.
    if (b.start, b.end) < (a.start, a.end) {
        core::mem::swap(first, second);
    }
    if second.span().start >= first.span().end {
        2
    } else {
        1
    }
}
#[inline(always)]
fn small_length<E: Entry>(source_len: usize, edits: &[E]) -> Result<usize, EditError> {
    let (removed, added) = match edits {
        [first] => {
            let span = first.span();
            (
                (span.end - span.start) as usize,
                Some(first.replacement().len()),
            )
        }
        [first, second] => {
            let first_span = first.span();
            let second_span = second.span();
            let removed = (first_span.end - first_span.start) as usize
                + (second_span.end - second_span.start) as usize;
            let added = first
                .replacement()
                .len()
                .checked_add(second.replacement().len());
            (removed, added)
        }
        _ => {
            let removed = edits
                .iter()
                .map(|edit| {
                    let span = edit.span();
                    (span.end - span.start) as usize
                })
                .sum();
            let added = edits.iter().try_fold(0usize, |len, edit| {
                len.checked_add(edit.replacement().len())
            });
            (removed, added)
        }
    };
    finish_length(source_len, removed, added)
}
#[inline(always)]
fn finish_length(
    source_len: usize,
    removed: usize,
    added: Option<usize>,
) -> Result<usize, EditError> {
    let output_len = added
        .and_then(|n| (source_len - removed).checked_add(n))
        .ok_or(EditError::OutputTooLarge)?;
    if output_len > u32::MAX as usize {
        return Err(EditError::OutputTooLarge);
    }
    Ok(output_len)
}

#[cfg(test)]
mod tests {
    use super::*;
    use vize_l0::SourceRoot;

    #[test]
    fn compaction_classifies_only_kept_entries_and_keeps_the_stable_hole_sequence() {
        let root = SourceRoot::new("abcdefgh").unwrap();
        let candidates = [
            (Span::new(0, 1), "A"),
            (Span::new(0, 4), "discarded non-byte rewrite"),
            (Span::new(1, 2), "B"),
            (Span::new(1, 3), "discarded overlap"),
            (Span::new(2, 3), "C"),
            (Span::new(2, 5), "discarded overlap"),
            (Span::new(3, 4), "D"),
            (Span::new(4, 5), "E"),
            (Span::new(5, 6), "F"),
            (Span::new(6, 7), "G"),
            (Span::new(7, 8), "H"),
        ];
        assert!(candidates.iter().all(|(span, _)| root.contains_span(*span)));
        let mut edits = candidates.map(|(span, replacement)| Replacement { span, replacement });
        let summary = compact(&mut edits, true).unwrap();
        assert_eq!(summary.kept, 8);
        assert_eq!(summary.removed, 8);
        assert_eq!(summary.added, Some(8));
        assert!(summary.single_byte);
        assert!(
            edits[..summary.kept]
                .iter()
                .map(Entry::replacement)
                .eq(["A", "B", "C", "D", "E", "F", "G", "H"])
        );

        for (text, candidates, removed, added) in [
            (
                "abcdef",
                [
                    (Span::new(0, 2), "AB"),
                    (Span::new(2, 4), "CD"),
                    (Span::new(4, 6), "EF"),
                ],
                6,
                6,
            ),
            (
                "αβγ",
                [
                    (Span::new(0, 2), "Ω"),
                    (Span::new(2, 4), "Ψ"),
                    (Span::new(4, 6), "Σ"),
                ],
                6,
                6,
            ),
            (
                "abc",
                [
                    (Span::new(0, 0), ""),
                    (Span::new(0, 0), ""),
                    (Span::new(3, 3), ""),
                ],
                0,
                0,
            ),
        ] {
            let root = SourceRoot::new(text).unwrap();
            assert!(candidates.iter().all(|(span, _)| root.contains_span(*span)));
            let mut edits = candidates.map(|(span, replacement)| Replacement { span, replacement });
            let summary = compact(&mut edits, true).unwrap();
            assert_eq!(summary.kept, 3);
            assert_eq!(summary.removed, removed);
            assert_eq!(summary.added, Some(added));
            assert!(!summary.single_byte);
        }
    }
}

#[cfg(test)]
mod arithmetic_tests;
