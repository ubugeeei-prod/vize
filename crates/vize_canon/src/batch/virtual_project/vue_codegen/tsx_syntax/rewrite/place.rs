//! Where an old range is in the new text.

use std::ops::Range;

use super::{Piece, Region, Rewrite};

impl Rewrite {
    /// Every new range of a run that moved whole.
    pub(in super::super::super) fn places(
        &self,
        range: &Range<usize>,
    ) -> Option<Vec<Range<usize>>> {
        let holds = |piece: &&Piece| piece.old.start <= range.start && range.end <= piece.old.end;
        let mut places = vec![self.exact(range)?];
        places.extend(self.copies.iter().filter(holds).map(|it| it.place(range)));
        Some(places)
    }

    /// Every new run that holds bytes of `range`.
    pub(super) fn runs(&self, range: &Range<usize>) -> Vec<Range<usize>> {
        self.pieces
            .iter()
            .chain(&self.copies)
            .filter_map(|piece| {
                let part = piece.old.start.max(range.start)..piece.old.end.min(range.end);
                (part.start < part.end).then(|| piece.place(&part))
            })
            .collect()
    }

    /// The new range of a range copied as one run.
    pub(super) fn exact(&self, range: &Range<usize>) -> Option<Range<usize>> {
        let piece = self.piece_at(range.start)?;
        (range.end <= piece.old.end).then(|| piece.place(range))
    }

    /// The new range, and whether it moved as one copied run. A range across
    /// an edit covers the whole rewritten region.
    pub(super) fn range(&self, range: &Range<usize>) -> (Range<usize>, bool) {
        if let Some(moved) = self.exact(range) {
            return (moved, true);
        }
        let start = self.start(range.start);
        let end = if range.is_empty() {
            start
        } else {
            self.end(range.end).max(start)
        };
        (start..end, false)
    }

    fn piece_at(&self, offset: usize) -> Option<&Piece> {
        let index = self
            .pieces
            .partition_point(|piece| piece.old.start <= offset);
        index
            .checked_sub(1)
            .and_then(|index| self.pieces.get(index))
            .filter(|piece| offset < piece.old.end)
    }

    /// The first region, in sorted and disjoint order, that ends no earlier.
    fn region(&self, ends_before: impl Fn(&Region) -> bool) -> Option<&Region> {
        self.regions.get(self.regions.partition_point(ends_before))
    }

    fn start(&self, offset: usize) -> usize {
        if let Some(region) = self
            .region(|region| region.old.end <= offset)
            .filter(|region| region.old.start <= offset)
        {
            return region.new.start;
        }
        self.piece_at(offset).map_or(self.text.len(), |piece| {
            piece.place(&(offset..offset)).start
        })
    }

    fn end(&self, offset: usize) -> usize {
        if let Some(region) = self
            .region(|region| region.old.end < offset)
            .filter(|region| region.old.start < offset)
        {
            return region.new.end;
        }
        let index = self
            .pieces
            .partition_point(|piece| piece.old.start < offset);
        index
            .checked_sub(1)
            .and_then(|index| self.pieces.get(index))
            .filter(|piece| offset <= piece.old.end)
            .map_or(0, |piece| piece.place(&(offset..offset)).start)
    }
}
