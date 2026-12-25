//! Template values the projection repairs, for the compiler error they carry.
//!
//! The projection keeps an unfinished template value parseable: `count +`
//! becomes `count`, so TypeScript never sees the syntax error and keeps
//! checking the whole program. A projection that owns diagnostics records the
//! value it repaired here, as do a verbatim `v-else-if` condition and event
//! handler whose error TypeScript reports at a generated token no mapping
//! covers. The caller
//! reports Vue's invalid-expression error for each once, beside the native
//! diagnostics. Other verbatim values keep their mapped native syntax
//! diagnostics and are not recorded.
//!
//! Recording happens only on the repair path, so valid templates do no work.

use std::cell::RefCell;

thread_local! {
    /// Generation is synchronous per thread, like the bindings table.
    static CURRENT: RefCell<Option<Vec<(u32, u32)>>> = const { RefCell::new(None) };
}

/// Collects for one generation; restores an outer collection on drop.
pub(crate) struct Collection {
    outer: Option<Option<Vec<(u32, u32)>>>,
}

/// Start collecting the template-relative spans of repaired values.
pub(crate) fn collect() -> Collection {
    let outer = CURRENT.with_borrow_mut(|current| current.replace(Vec::new()));
    Collection { outer: Some(outer) }
}

impl Collection {
    /// The recorded spans in source order, each once.
    pub(crate) fn finish(mut self) -> Vec<(u32, u32)> {
        let outer = self.outer.take().unwrap_or_default();
        let mut spans = CURRENT
            .with_borrow_mut(|current| core::mem::replace(current, outer))
            .unwrap_or_default();
        spans.sort_unstable();
        spans.dedup();
        spans
    }
}

impl Drop for Collection {
    fn drop(&mut self) {
        if let Some(outer) = self.outer.take() {
            CURRENT.with_borrow_mut(|current| *current = outer);
        }
    }
}

/// Note that the projection owning the template value `start..end` repaired it.
pub(crate) fn record(start: u32, end: u32) {
    CURRENT.with_borrow_mut(|current| {
        if let Some(spans) = current {
            spans.push((start, end));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{collect, record};

    #[test]
    fn only_an_active_collection_records_and_nesting_restores_the_outer() {
        record(1, 2);
        let outer = collect();
        record(9, 12);
        let inner = collect();
        record(4, 6);
        record(4, 6);
        assert_eq!(inner.finish(), [(4, 6)]);
        record(3, 5);
        assert_eq!(outer.finish(), [(3, 5), (9, 12)]);
        record(7, 8);
        assert_eq!(collect().finish(), []);
    }
}
