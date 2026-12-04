//! Shared admission, stable ordering, overlap and length policy.

use super::super::emission::{Entry, Replacement};
use super::super::{EditError, SpanEdit, VersionedSource};
use core::marker::PhantomData;
use vize_l0::{SmallVec, Span};

pub(super) trait BuildEntry<'source, 'replacement, K>: Entry {
    fn checked(
        snapshot: VersionedSource<'source, K>,
        span: Span,
        replacement: &'replacement str,
    ) -> Self;
}
impl<'source, 'replacement, K: Copy> BuildEntry<'source, 'replacement, K>
    for SpanEdit<'source, 'replacement, K>
{
    #[inline(always)]
    fn checked(
        snapshot: VersionedSource<'source, K>,
        span: Span,
        replacement: &'replacement str,
    ) -> Self {
        Self {
            snapshot,
            span,
            replacement,
        }
    }
}
impl<'source, 'replacement, K> BuildEntry<'source, 'replacement, K> for Replacement<'replacement> {
    #[inline(always)]
    fn checked(_: VersionedSource<'source, K>, span: Span, replacement: &'replacement str) -> Self {
        Self { span, replacement }
    }
}

struct CheckedCandidates<'source, K, I, E> {
    snapshot: VersionedSource<'source, K>,
    candidates: I,
    entry: PhantomData<E>,
}
impl<'source, 'replacement, K: Copy + Eq, I, E> Iterator for CheckedCandidates<'source, K, I, E>
where
    I: Iterator<Item = (Span, &'replacement str)>,
    E: BuildEntry<'source, 'replacement, K>,
{
    type Item = E;
    #[inline(always)]
    fn next(&mut self) -> Option<Self::Item> {
        loop {
            let (span, replacement) = self.candidates.next()?;
            if self.snapshot.root.contains_span(span) {
                return Some(E::checked(self.snapshot, span, replacement));
            }
        }
    }
    #[inline]
    fn size_hint(&self) -> (usize, Option<usize>) {
        (0, self.candidates.size_hint().1)
    }
}

// Only these two sealed storage layouts are used. The compact payload is 96 B
// on the CLI's 64-bit hosts, within the existing two full-token payload's 128 B.
// Capacity four is the largest power of two within that existing byte budget.
pub(super) trait Storage<E: Entry>: Sized {
    fn new() -> Self;
    fn push_initial(&mut self, edit: E);
    fn try_push(&mut self, edit: E) -> Result<(), EditError>;
    fn as_slice(&self) -> &[E];
    fn as_mut_slice(&mut self) -> &mut [E];
    fn retain(&mut self, keep: impl FnMut(&mut E) -> bool);
}
macro_rules! storage {
    ($($capacity:literal),+ $(,)?) => {$(
        impl<E: Entry> Storage<E> for SmallVec<[E; $capacity]> {
            #[inline(always)] fn new() -> Self { SmallVec::new() }
            #[inline(always)] fn push_initial(&mut self, edit: E) { self.push(edit); }
            #[inline(always)] fn try_push(&mut self, edit: E) -> Result<(), EditError> {
                self.try_reserve(1).map_err(|_| EditError::AllocationFailed)?;
                self.push(edit);
                Ok(())
            }
            #[inline(always)] fn as_slice(&self) -> &[E] { SmallVec::as_slice(self) }
            #[inline(always)] fn as_mut_slice(&mut self) -> &mut [E] { SmallVec::as_mut_slice(self) }
            #[inline(always)] fn retain(&mut self, keep: impl FnMut(&mut E) -> bool) {
                SmallVec::retain(self, keep);
            }
        }
    )+};
}
storage!(2, 4);

// Consumers only choose ownership/borrowing. They do not repeat selection.
pub(super) trait Consume<E: Entry, S: Storage<E>, R> {
    fn one(self, edit: E, output_len: usize) -> Result<R, EditError>;
    fn pair(self, edits: [E; 2], count: usize, output_len: usize) -> Result<R, EditError>;
    fn many(self, edits: S, output_len: usize) -> Result<R, EditError>;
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
    fn many(self, edits: S, output_len: usize) -> Result<R, EditError> {
        (self.0)(edits.as_slice(), output_len)
    }
}

#[inline(always)]
pub(super) fn select<'source, 'replacement, K: Copy + Eq, E, S, F, R>(
    snapshot: VersionedSource<'source, K>,
    candidates: impl IntoIterator<Item = (Span, &'replacement str)>,
    consume: F,
) -> Result<Option<R>, EditError>
where
    E: BuildEntry<'source, 'replacement, K>,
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
    let mut last_end = 0;
    let mut removed = 0usize;
    let mut added = Some(0usize);
    edits.retain(|edit| {
        let span = edit.span();
        if span.start < last_end {
            return false;
        }
        last_end = span.end;
        // Accepted spans are disjoint, so removed bytes cannot exceed the source.
        removed += (span.end - span.start) as usize;
        added = added.and_then(|len| len.checked_add(edit.replacement().len()));
        true
    });
    let output_len = finish_length(snapshot.root.source().len(), removed, added)?;
    consume.many(edits, output_len).map(Some)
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
