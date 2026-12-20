//! Select the Vapor runtime's conditional ABI at the synchronous compile boundary.
//! Like whitespace mode, this is scoped to one worker and restores nested calls
//! on unwind, without changing public Rust compiler option literals.

use std::cell::Cell;

thread_local! {
    // None selects callbacks. An indexed compile reserves disjoint key ranges
    // for its chains, including nested conditions generated within each branch.
    static NEXT_KEY: Cell<Option<usize>> = const { Cell::new(None) };
}

/// Compile for the indexed `createIf` introduced in Vue 3.6.0-rc.20 when enabled.
pub fn with_indexed_if<R>(enabled: bool, compile: impl FnOnce() -> R) -> R {
    struct Restore(Option<usize>);
    impl Drop for Restore {
        fn drop(&mut self) {
            NEXT_KEY.set(self.0);
        }
    }

    let _restore = Restore(NEXT_KEY.replace(enabled.then_some(0)));
    compile()
}

pub(crate) fn indexed_if() -> bool {
    NEXT_KEY.get().is_some()
}

pub(crate) fn reserve_keys(count: usize) -> usize {
    let key = NEXT_KEY.get().unwrap_or_default();
    NEXT_KEY.set(Some(key + count));
    key
}
