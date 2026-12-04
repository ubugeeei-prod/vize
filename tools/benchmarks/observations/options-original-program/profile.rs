//! Frozen complete public SFC call. Parsing, construction, analysis, finish,
//! serialization and owned intermediate destruction are inside each window.
//! Only input JSON loading and final returned JSON destruction are outside.
#[path = "options_original_public_capture.rs"]
mod public;

use davinci_harness::{
    alloc::{self, CountingAllocator},
    instruction,
};
use serde_json::{Value, json};
use std::hint::black_box;

#[global_allocator]
static ALLOCATOR: CountingAllocator = CountingAllocator::mimalloc();

#[inline(never)]
fn call<T>(routine: impl FnOnce() -> T) -> T {
    black_box(routine())
}

#[cfg(all(target_os = "linux", target_arch = "x86_64"))]
fn instructions<T>(routine: impl FnOnce() -> T) -> T {
    davinci_harness::valgrind_requests::callgrind::start_instrumentation();
    davinci_harness::valgrind_requests::callgrind::zero_stats();
    let value = call(routine);
    davinci_harness::valgrind_requests::callgrind::stop_instrumentation();
    value
}
#[cfg(not(all(target_os = "linux", target_arch = "x86_64")))]
fn instructions<T>(_: impl FnOnce() -> T) -> T {
    panic!("Linux x86_64 Callgrind only")
}

fn main() {
    alloc::mark_installed();
    let args = std::env::args().collect::<Vec<_>>();
    let spec: Value = serde_json::from_slice(&std::fs::read(&args[1]).unwrap()).unwrap();
    let index: usize = args[2].parse().unwrap();
    let mode = &args[3];
    let warm = args[4] == "warm";
    assert_eq!(instruction::requested(), mode == "ir");
    instruction::initialize();
    let cases = spec["cases"].as_array().unwrap();
    let targets = spec["targets"].as_array().unwrap();
    let maps = spec["sourceMaps"].as_array().unwrap();
    assert!(index < cases.len() * targets.len() * maps.len());
    let case = &cases[index / (targets.len() * maps.len())];
    let target = targets[index / maps.len() % targets.len()]
        .as_str()
        .unwrap();
    let source_map = maps[index % maps.len()].as_bool().unwrap();
    let once = || public::capture(case, spec["filename"].as_str().unwrap(), target, source_map);
    if warm {
        for _ in 0..16 {
            drop(black_box(once()));
        }
    }
    let (packet, allocation) = if mode == "alloc" {
        let (value, stats) = alloc::measure_returning(|| call(once));
        (value, Some(stats.unwrap()))
    } else if mode == "ir" {
        (instructions(once), None)
    } else {
        assert_eq!(mode, "probe");
        (call(once), None)
    };
    println!(
        "{}",
        json!({
            "mode": mode, "warm": warm, "index": index, "packet": packet,
            "sourceBytes": case["source"].as_str().unwrap().len(),
            "allocation": allocation.map(|stats| json!({"calls":stats.calls,"peakBytesOverStart":stats.peak_bytes_over_start})),
        })
    );
}
