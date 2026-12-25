//! The byte markers one script block's prefilters have searched for.

use std::cell::{OnceCell, RefCell};

use memchr::memmem;
use vize_shared_lib::FxHashMap;

use super::js_source::{imports_from_vue, source_may_define_component_options};

/// One script block and the answers its prefilters already found.
///
/// Every enabled built-in script rule gates on a few substring searches over
/// the same block, and many share their needles: `defineProps`, `computed`,
/// `props`, `export default`. Each search used to build a `memmem` searcher
/// and scan the whole block again, so a block paid one full scan per needle
/// per rule. A block now scans for a needle at most once.
pub(in crate::linter::script_rules) struct BlockMarkers<'s> {
    source: &'s str,
    pairs: OnceCell<BytePairs>,
    found: RefCell<FxHashMap<&'static [u8], bool>>,
    component_options: OnceCell<bool>,
    vue_import: OnceCell<bool>,
}

impl<'s> BlockMarkers<'s> {
    pub(in crate::linter::script_rules) fn new(source: &'s str) -> Self {
        Self {
            source,
            pairs: OnceCell::new(),
            found: RefCell::default(),
            component_options: OnceCell::new(),
            vue_import: OnceCell::new(),
        }
    }

    pub(super) fn source(&self) -> &'s str {
        self.source
    }

    /// Whether the block contains `needle`.
    pub(super) fn contains(&self, needle: &'static [u8]) -> bool {
        // Most needles are absent, and nearly all of those have a byte pair
        // the block never spells.
        let pairs = self
            .pairs
            .get_or_init(|| BytePairs::of(self.source.as_bytes()));
        if !pairs.may_contain(needle) {
            return false;
        }
        if let Some(found) = self.found.borrow().get(needle) {
            return *found;
        }
        let found = memmem::find(self.source.as_bytes(), needle).is_some();
        self.found.borrow_mut().insert(needle, found);
        found
    }

    /// [`source_may_define_component_options`] for this block.
    pub(super) fn may_define_component_options(&self) -> bool {
        *self
            .component_options
            .get_or_init(|| source_may_define_component_options(self.source.as_bytes()))
    }

    /// [`imports_from_vue`] for this block.
    pub(super) fn imports_from_vue(&self) -> bool {
        *self
            .vue_import
            .get_or_init(|| imports_from_vue(self.source.as_bytes()))
    }
}

/// A 4,096-bit filter of the adjacent byte pairs a block spells.
struct BytePairs([u64; 64]);

impl BytePairs {
    fn of(bytes: &[u8]) -> Self {
        let mut pairs = [0_u64; 64];
        for (first, second) in bytes.iter().zip(bytes.iter().skip(1)) {
            let (word, bit) = Self::slot(*first, *second);
            if let Some(word) = pairs.get_mut(word) {
                *word |= bit;
            }
        }
        Self(pairs)
    }

    /// Letters differ in their low six bits, so letter pairs never collide
    /// with other letter pairs.
    #[inline]
    const fn slot(first: u8, second: u8) -> (usize, u64) {
        ((first & 63) as usize, 1 << (second & 63))
    }

    fn may_contain(&self, needle: &[u8]) -> bool {
        needle
            .iter()
            .zip(needle.iter().skip(1))
            .all(|(first, second)| {
                let (word, bit) = Self::slot(*first, *second);
                self.0.get(word).is_some_and(|word| word & bit != 0)
            })
    }
}

#[cfg(test)]
mod tests {
    use super::BlockMarkers;

    #[test]
    fn finds_exactly_the_needles_the_block_spells() {
        let markers =
            BlockMarkers::new("import { ref } from 'vue'\nconst total = computed(() => a.b)");
        for (needle, expected) in [
            ("ref", true),
            ("computed", true),
            ("vue", true),
            ("vuex", false),
            ("defineProps", false),
            ("$", false),
            ("=", true),
            ("x", false),
        ] {
            // The second search answers from the cache.
            for _ in 0..2 {
                let found = markers.contains(needle.as_bytes());
                assert_eq!(found, expected, "{needle}");
            }
        }
    }

    #[test]
    fn an_empty_block_spells_nothing() {
        let found = BlockMarkers::new("").contains(b"ref");
        assert!(!found);
    }
}
