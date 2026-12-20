//! Select the Vapor runtime's conditional ABI at the synchronous compile boundary.
//! Like whitespace mode, this is scoped to one worker and restores nested calls
//! on unwind, without changing public Rust compiler option literals.

use std::cell::Cell;

thread_local! {
    static INDEXED: Cell<bool> = const { Cell::new(false) };
}

/// Compile for the indexed `createIf` introduced in Vue 3.6.0-rc.20 when enabled.
pub fn with_indexed_if<R>(enabled: bool, compile: impl FnOnce() -> R) -> R {
    struct Restore(bool);
    impl Drop for Restore {
        fn drop(&mut self) {
            INDEXED.set(self.0);
        }
    }

    let _restore = Restore(INDEXED.replace(enabled));
    compile()
}

pub(crate) fn indexed_if() -> bool {
    INDEXED.get()
}
