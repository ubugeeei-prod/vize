//! Select diagnostic edits in their reporting order for one retained document.
//! Selection and emission share their kernels for full tokens and direct batches.

use super::emission::{self, Replacement};
use super::{EditError, EditSet, SpanEdit, VersionedSource};
use vize_l0::{SmallVec, Span, String};

mod kernel;
use kernel::{Borrowed, Consume};

type FullEntries<'source, 'replacement, K> = SmallVec<[SpanEdit<'source, 'replacement, K>; 2]>;
type CompactEntries<'replacement> = SmallVec<[Replacement<'replacement>; 4]>;

/// Selected edits in byte order. Existing full tokens retain their snapshots.
pub struct SelectedEdits<'source, 'replacement, K> {
    snapshot: VersionedSource<'source, K>,
    edits: FullEntries<'source, 'replacement, K>,
    output_len: usize,
}

struct Owned<'source, K>(VersionedSource<'source, K>);
impl<'source, 'replacement, K: Copy + Eq>
    Consume<
        SpanEdit<'source, 'replacement, K>,
        FullEntries<'source, 'replacement, K>,
        SelectedEdits<'source, 'replacement, K>,
    > for Owned<'source, K>
{
    #[inline(always)]
    fn one(
        self,
        edit: SpanEdit<'source, 'replacement, K>,
        output_len: usize,
    ) -> Result<SelectedEdits<'source, 'replacement, K>, EditError> {
        let mut edits = SmallVec::new();
        edits.push(edit);
        self.many(edits, output_len)
    }
    #[inline(always)]
    fn pair(
        self,
        edits: [SpanEdit<'source, 'replacement, K>; 2],
        count: usize,
        output_len: usize,
    ) -> Result<SelectedEdits<'source, 'replacement, K>, EditError> {
        let mut owned = SmallVec::new();
        for edit in edits.get(..count).ok_or(EditError::InvalidRange)? {
            owned.push(*edit);
        }
        self.many(owned, output_len)
    }
    #[inline(always)]
    fn many(
        self,
        edits: FullEntries<'source, 'replacement, K>,
        output_len: usize,
    ) -> Result<SelectedEdits<'source, 'replacement, K>, EditError> {
        Ok(SelectedEdits {
            snapshot: self.0,
            edits,
            output_len,
        })
    }
}

impl<'source, K: Copy + Eq> VersionedSource<'source, K> {
    /// Drop invalid ranges, stably sort (start,end), and keep the first
    /// nonoverlapping edits. Equal-offset insertions retain diagnostic order.
    #[inline]
    pub fn select_edits<'replacement>(
        self,
        candidates: impl IntoIterator<Item = (Span, &'replacement str)>,
    ) -> Result<Option<SelectedEdits<'source, 'replacement, K>>, EditError> {
        kernel::select::<
            _,
            SpanEdit<'source, 'replacement, K>,
            FullEntries<'source, 'replacement, K>,
            _,
            _,
        >(self, candidates, Owned(self))
    }

    /// Keep the full-token storage within its builder until the borrowed
    /// consumer finishes. Application still checks the actual current snapshot.
    #[inline]
    pub fn with_selected_edits<'replacement, R>(
        self,
        candidates: impl IntoIterator<Item = (Span, &'replacement str)>,
        consume: impl for<'edits> FnOnce(
            EditSet<'edits, 'source, 'replacement, K>,
        ) -> Result<R, EditError>,
    ) -> Result<Option<R>, EditError> {
        kernel::select::<
            _,
            SpanEdit<'source, 'replacement, K>,
            FullEntries<'source, 'replacement, K>,
            _,
            _,
        >(
            self,
            candidates,
            Borrowed(
                #[inline(always)]
                |edits: &[SpanEdit<'source, 'replacement, K>], output_len: usize| {
                    consume(EditSet {
                        snapshot: self,
                        edits,
                        output_len,
                    })
                },
            ),
        )
    }

    /// Apply one diagnostic batch against the host's actual current snapshot.
    /// Check authority before consuming candidates or allocating selection
    /// storage, then recheck before any output copy/allocation/application.
    /// The host must hold its ordinary synchronization throughout the call.
    #[inline(always)]
    pub fn apply_selected_edits<'replacement>(
        self,
        current: VersionedSource<'_, K>,
        candidates: impl IntoIterator<Item = (Span, &'replacement str)>,
    ) -> Result<Option<String>, EditError> {
        self.check(current)?;
        kernel::select::<_, Replacement<'replacement>, CompactEntries<'replacement>, _, _>(
            self,
            candidates,
            Borrowed(
                #[inline(always)]
                |edits: &[Replacement<'replacement>], output_len: usize| {
                    self.check(current)?;
                    emission::emit(self, edits, output_len)
                },
            ),
        )
    }
}

impl<'source, 'replacement, K: Copy + Eq> SelectedEdits<'source, 'replacement, K> {
    /// Obtain the same checked full-token view for publication/application.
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
