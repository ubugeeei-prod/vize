//! First-seen dynamic prop names without repeats.
//!
//! Patch facts append each dynamic prop name as they meet it and drop the
//! repeats once at the end. Checking each name against every earlier one
//! is quadratic in full string compares on a wide element. Past a few
//! names, a 1024-bit filter answers "not seen" for nearly every name, and
//! only a filter hit compares strings.

use alloc::vec::Vec as StdVec;
use vize_shared_lib::String;

/// Lists up to this long are checked name by name, without a filter.
const DIRECT: usize = 16;

/// Keep the first occurrence of each name in `names`, in order.
#[inline]
pub(super) fn retain_first(names: &mut StdVec<String>) {
    if names.len() > 1 {
        retain_first_of_many(names);
    }
}

#[inline(never)]
fn retain_first_of_many(names: &mut StdVec<String>) {
    let mut filter = [0u64; 16];
    let filtered = names.len() > DIRECT;
    let mut at = 0;
    while let Some(name) = names.get(at) {
        let mut maybe_seen = true;
        if filtered {
            for bit in bits(name.as_str()) {
                if let Some(word) = filter.get_mut(bit / 64) {
                    let mask = 1 << (bit % 64);
                    maybe_seen &= *word & mask != 0;
                    *word |= mask;
                }
            }
        }
        let seen = maybe_seen
            && names
                .get(..at)
                .is_some_and(|earlier| earlier.contains(name));
        if seen {
            names.remove(at);
        } else {
            at += 1;
        }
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
    use super::{DIRECT, retain_first};
    use alloc::vec::Vec as StdVec;
    use vize_shared_lib::String;

    fn names(count: usize) -> StdVec<String> {
        (0..count)
            .map(|i| vize_shared_lib::cstr!("bound-{i:02}"))
            .collect()
    }

    #[test]
    fn keeps_first_seen_order_with_and_without_the_filter() {
        for count in [2, DIRECT, DIRECT + 1, 40] {
            let spelled = names(count);
            let mut seen: StdVec<String> = spelled
                .iter()
                .chain(spelled.iter().rev())
                .cloned()
                .collect();
            seen.insert(1, String::from("bound-00"));
            retain_first(&mut seen);
            assert_eq!(seen, spelled, "{count}");
        }
        let mut one = names(1);
        retain_first(&mut one);
        assert_eq!(one, names(1));
    }
}
