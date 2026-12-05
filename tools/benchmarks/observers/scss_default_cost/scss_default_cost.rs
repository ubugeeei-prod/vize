#![cfg(all(feature = "original-scss-products", not(target_arch = "wasm32")))]
#![expect(
    clippy::unwrap_used,
    reason = "isolated immutable benchmark inputs and output"
)]

use davinci_harness::alloc::CountingAllocator;
use std::alloc::System;

#[global_allocator]
static ALLOCATOR: CountingAllocator<System> = CountingAllocator::system();

#[path = "scss_default_cost/observer.rs"]
mod observer;

#[test]
#[ignore = "FIRST immutable four-build cost campaign only"]
fn observe_default_scss_cost() {
    observer::observe();
}
