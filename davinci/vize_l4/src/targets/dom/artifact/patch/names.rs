//! First-seen dynamic prop names without repeats.
//!
//! A wide element lists every dynamic prop once, so a linear `contains` per
//! name is quadratic in full string compares. Past a few names, a 1024-bit
//! filter answers "not seen" for nearly every new name, and only a filter
//! hit compares strings.

use alloc::vec::Vec as StdVec;
use vize_l0::String;

/// Names below this count are compared directly: no filter is built.
const DIRECT: usize = 8;

#[derive(Default)]
pub(super) struct DynamicNames {
    filter: Option<[u64; 16]>,
    /// Names already in `filter`; later names, pushed by any writer, are
    /// added before the next query.
    indexed: usize,
}

impl DynamicNames {
    /// Append `name` unless `names` already holds it.
    #[inline]
    pub(super) fn push(&mut self, names: &mut StdVec<String>, name: String) {
        if !self.contains(names, name.as_str()) {
            names.push(name);
        }
    }

    fn contains(&mut self, names: &[String], name: &str) -> bool {
        if names.len() < DIRECT {
            return names.iter().any(|seen| seen.as_str() == name);
        }
        let filter = self.filter.get_or_insert([0; 16]);
        for seen in names.get(self.indexed..).unwrap_or_default() {
            for bit in bits(seen.as_str()) {
                if let Some(word) = filter.get_mut(bit / 64) {
                    *word |= 1 << (bit % 64);
                }
            }
        }
        self.indexed = names.len();
        bits(name).iter().all(|&bit| {
            filter
                .get(bit / 64)
                .is_some_and(|word| word & (1 << (bit % 64)) != 0)
        }) && names.iter().any(|seen| seen.as_str() == name)
    }
}

/// Two filter positions (0..1024) from one multiplicative hash of `name`.
#[inline]
fn bits(name: &str) -> [usize; 2] {
    let hash = name.bytes().fold(name.len() as u64, |hash, byte| {
        (hash.rotate_left(5) ^ u64::from(byte)).wrapping_mul(0x517c_c1b7_2722_0a95)
    });
    [(hash >> 54) as usize, ((hash >> 44) & 0x3ff) as usize]
}

#[cfg(test)]
mod tests {
    use super::{DIRECT, DynamicNames};
    use alloc::vec::Vec as StdVec;
    use vize_l0::String;

    #[test]
    fn keeps_first_seen_order_without_repeats_on_both_sides_of_the_filter() {
        let mut names = StdVec::new();
        let mut set = DynamicNames::default();
        let spelled: StdVec<String> = (0..40).map(|i| vize_l0::cstr!("bound-{i:02}")).collect();
        for name in spelled.iter().chain(spelled.iter().rev()) {
            set.push(&mut names, name.clone());
        }
        // A writer that bypasses the set is still seen by the next query.
        names.push(String::from("onUpdate:modelValue"));
        set.push(&mut names, String::from("onUpdate:modelValue"));
        set.push(&mut names, String::from("bound-00"));
        let mut expected = spelled.clone();
        expected.push(String::from("onUpdate:modelValue"));
        assert_eq!(names, expected);
        assert!(names.len() > DIRECT);
    }
}
