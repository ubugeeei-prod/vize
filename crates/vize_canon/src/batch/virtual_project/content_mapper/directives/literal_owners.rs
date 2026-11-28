//! Exact literal ownership, indexed only when a lookup actually needs it.

use std::ops::Range;
use vize_l0::FxHashSet;

use super::echo_ranges::INDEX_THRESHOLD;

pub(super) struct LiteralOwners<'a> {
    ranges: Vec<&'a Range<usize>>,
    indexed: Option<FxHashSet<&'a Range<usize>>>,
}

impl<'a> LiteralOwners<'a> {
    pub(super) fn new(ranges: Vec<&'a Range<usize>>) -> Self {
        Self {
            ranges,
            indexed: None,
        }
    }

    pub(super) fn contains(&mut self, source: &Range<usize>) -> bool {
        if self.ranges.len() <= INDEX_THRESHOLD {
            return self.ranges.iter().any(|range| **range == *source);
        }
        // Owned $AttrValue checks bypass this query. They must not pay for a
        // hash table that no membership probe will ever read.
        self.indexed
            .get_or_insert_with(|| self.ranges.iter().copied().collect())
            .contains(source)
    }
}

#[cfg(test)]
mod tests {
    use super::{INDEX_THRESHOLD, LiteralOwners};

    #[test]
    fn large_owner_inventory_waits_for_a_real_membership_query() {
        let ranges = (0..INDEX_THRESHOLD + 1)
            .map(|index| index * 4..index * 4 + 2)
            .collect::<Vec<_>>();
        let mut owners = LiteralOwners::new(ranges.iter().collect());
        assert!(owners.indexed.is_none());
        let observed = [0..2, 1..2, 8..10, 0..0, 1024..1026, 2048..2050]
            .map(|source| owners.contains(&source));
        assert_eq!(observed, [true, false, true, false, true, false]);
        assert!(owners.indexed.is_some());
    }

    #[test]
    fn small_duplicate_owner_inventory_keeps_linear_exact_range_membership() {
        let ranges = [0..3, 0..3, 3..3, 3..6];
        let mut owners = LiteralOwners::new(ranges.iter().collect());
        let mut observed = Vec::new();
        for start in 0..8 {
            for end in start..8 {
                let source = start..end;
                observed.push(owners.contains(&source));
            }
        }
        assert_eq!(
            observed,
            [
                false, false, false, true, false, false, false, false, // start = 0
                false, false, false, false, false, false, false, // start = 1
                false, false, false, false, false, false, // start = 2
                true, false, false, true, false, // start = 3
                false, false, false, false, // start = 4
                false, false, false, // start = 5
                false, false, // start = 6
                false, // start = 7
            ],
        );
        assert!(owners.indexed.is_none());
    }
}
