//! Requested allocation traffic beside the existing live/peak counter.

use davinci_harness::alloc::{self, CountingAllocator};
use std::alloc::{GlobalAlloc, Layout};
use std::sync::atomic::{AtomicU64, Ordering};

static REQUESTED: AtomicU64 = AtomicU64::new(0);

struct TrafficAllocator(CountingAllocator);

#[global_allocator]
static ALLOCATOR: TrafficAllocator = TrafficAllocator(CountingAllocator::mimalloc());

// SAFETY: Every operation forwards the exact pointer/layout to the installed
// counting allocator; the extra atomic records successful requested bytes only.
unsafe impl GlobalAlloc for TrafficAllocator {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        // SAFETY: The caller supplies the allocator contract unchanged.
        let pointer = unsafe { self.0.alloc(layout) };
        if !pointer.is_null() {
            REQUESTED.fetch_add(layout.size() as u64, Ordering::Relaxed);
        }
        pointer
    }

    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        // SAFETY: The caller supplies the allocator contract unchanged.
        let pointer = unsafe { self.0.alloc_zeroed(layout) };
        if !pointer.is_null() {
            REQUESTED.fetch_add(layout.size() as u64, Ordering::Relaxed);
        }
        pointer
    }

    unsafe fn realloc(&self, pointer: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        // SAFETY: The pointer, old layout and new size are forwarded unchanged.
        let replacement = unsafe { self.0.realloc(pointer, layout, size) };
        if !replacement.is_null() {
            REQUESTED.fetch_add(size as u64, Ordering::Relaxed);
        }
        replacement
    }

    unsafe fn dealloc(&self, pointer: *mut u8, layout: Layout) {
        // SAFETY: This is the exact pointer/layout supplied by the caller.
        unsafe { self.0.dealloc(pointer, layout) };
    }
}

pub(super) fn install() {
    alloc::mark_installed();
}

pub(super) fn measure<T>(routine: impl FnOnce() -> T) -> Option<(T, u64, alloc::AllocMetrics)> {
    let before = REQUESTED.load(Ordering::Relaxed);
    let (value, metrics) = alloc::measure_returning(routine);
    let bytes = REQUESTED.load(Ordering::Relaxed) - before;
    Some((value, bytes, metrics.unwrap()))
}
