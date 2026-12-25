//! CLI profile helpers whose behavior depends on binary build features.

use vize_shared_lib::profiler::AllocationSnapshot;

#[inline]
pub(crate) fn allocation_snapshot() -> Option<AllocationSnapshot> {
    #[cfg(feature = "profiling")]
    {
        Some(vize_shared_lib::profiler::allocation_snapshot())
    }

    #[cfg(not(feature = "profiling"))]
    {
        None
    }
}
