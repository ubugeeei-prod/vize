//! Counter instrumentation is a separate executable build; no new allocator.
use serde::Serialize;

#[cfg(callback_constructor_instrumented)]
#[global_allocator]
static ALLOCATOR: davinci_harness::alloc::CountingAllocator<std::alloc::System> =
    davinci_harness::alloc::CountingAllocator::system();
#[cfg(not(callback_constructor_instrumented))]
#[global_allocator]
static ALLOCATOR: std::alloc::System = std::alloc::System;

pub const INSTRUMENTED: bool = cfg!(callback_constructor_instrumented);
pub const ALLOCATOR_NAME: &str = if INSTRUMENTED {
    "counting-system"
} else {
    "system"
};

#[derive(Serialize)]
pub struct Metrics {
    pub calls: Option<u64>,
    pub peak_bytes_over_start: Option<u64>,
    pub live_bytes_change: Option<i64>,
}

pub fn initialize() {
    #[cfg(callback_constructor_instrumented)]
    davinci_harness::alloc::mark_installed();
}

pub fn window<T>(run: impl FnOnce() -> T) -> (T, Metrics) {
    #[cfg(callback_constructor_instrumented)]
    {
        let before = davinci_harness::alloc::stats().live_bytes;
        let (value, metrics) = davinci_harness::alloc::measure_returning(run);
        let metrics = metrics.expect("counting allocator installed");
        let after = davinci_harness::alloc::stats().live_bytes;
        (
            value,
            Metrics {
                calls: Some(metrics.calls),
                peak_bytes_over_start: Some(metrics.peak_bytes_over_start),
                live_bytes_change: Some(
                    i64::try_from(after).expect("bounded process heap")
                        - i64::try_from(before).expect("bounded process heap"),
                ),
            },
        )
    }
    #[cfg(not(callback_constructor_instrumented))]
    {
        (
            run(),
            Metrics {
                calls: None,
                peak_bytes_over_start: None,
                live_bytes_change: None,
            },
        )
    }
}
