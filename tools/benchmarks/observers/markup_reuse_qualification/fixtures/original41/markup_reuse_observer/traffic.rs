use serde::Serialize;

#[cfg(markup_reuse_instrumented)]
#[global_allocator]
static ALLOCATOR: davinci_harness::alloc::CountingAllocator =
    davinci_harness::alloc::CountingAllocator::mimalloc();

pub const INSTRUMENTED: bool = cfg!(markup_reuse_instrumented);
pub const ALLOCATOR_NAME: &str = if INSTRUMENTED {
    "counting-mimalloc"
} else {
    "system"
};

#[derive(Serialize)]
pub struct Metrics {
    pub calls: Option<u64>,
    pub peak_bytes_over_start: Option<u64>,
}

pub fn initialize() {
    #[cfg(markup_reuse_instrumented)]
    davinci_harness::alloc::mark_installed();
}

pub fn window<T>(routine: impl FnOnce() -> T) -> (T, Metrics) {
    #[cfg(markup_reuse_instrumented)]
    {
        let (value, metrics) = davinci_harness::alloc::measure_returning(routine);
        let metrics = metrics.expect("instrumented observer allocator must be installed");
        (
            value,
            Metrics {
                calls: Some(metrics.calls),
                peak_bytes_over_start: Some(metrics.peak_bytes_over_start),
            },
        )
    }
    #[cfg(not(markup_reuse_instrumented))]
    {
        (
            routine(),
            Metrics {
                calls: None,
                peak_bytes_over_start: None,
            },
        )
    }
}
