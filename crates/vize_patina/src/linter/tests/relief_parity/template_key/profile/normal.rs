//! Uninstrumented Patina library host: no global allocator override or counters.
//! Rust's ordinary System allocator applies, independently of the CLI's mimalloc.

use davinci_harness::alloc::AllocMetrics;

pub(super) fn install() {}

pub(super) fn measure<T>(_: impl FnOnce() -> T) -> Option<(T, u64, AllocMetrics)> {
    None
}
