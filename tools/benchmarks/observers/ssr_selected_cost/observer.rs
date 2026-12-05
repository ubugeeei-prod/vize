//! Observer-only full public SSR windows; installed unchanged on both sources.
#![expect(
    clippy::expect_used,
    reason = "fixed benchmark evidence must be complete"
)]

use std::time::Instant;

use davinci_harness::{alloc, instruction};
use serde_json::{Value, json};
use vize_atelier_ssr::differential::{on_both_lanes, with_legacy_lane};
use vize_atelier_ssr::{
    Allocator, CompilerError, SsrCodegenResult, SsrCompilerOptions, compile_ssr_with_options,
};

#[global_allocator]
static ALLOCATOR: alloc::CountingAllocator = alloc::CountingAllocator::mimalloc();

fn packet(diagnostics: Vec<CompilerError>, result: SsrCodegenResult) -> Value {
    let SsrCodegenResult {
        code,
        preamble,
        map,
    } = result;
    let diagnostics: Vec<_> = diagnostics
        .into_iter()
        .map(|error| {
            let CompilerError { code, message, loc } = error;
            json!({ "code": code as u16, "message": message, "loc": loc })
        })
        .collect();
    json!({ "code": code, "preamble": preamble, "map": map, "diagnostics": diagnostics })
}

fn main() {
    instruction::initialize();
    alloc::mark_installed();
    let mode = std::env::args().nth(1).expect("explicit observer mode");
    assert!(matches!(
        mode.as_str(),
        "packets" | "instructions" | "heap" | "wall"
    ));
    assert_eq!(instruction::requested(), mode == "instructions");
    let cases: Vec<Value> = serde_json::from_str(include_str!("ssr_selected_cost_inputs.json"))
        .expect("frozen external input bytes");
    assert_eq!(cases.len(), 22);
    for case in cases {
        let id = case["id"].as_str().expect("case id");
        let source = case["source"].as_str().expect("whole template");
        if mode == "packets" {
            let observe = || {
                let allocator = Allocator::new();
                let (_, diagnostics, result) =
                    compile_ssr_with_options(&allocator, source, SsrCompilerOptions::default());
                packet(diagnostics, result)
            };
            let (selected, lane, legacy) = on_both_lanes(observe);
            println!(
                "SSR_COST_PACKET={}",
                json!({ "id": id, "source": source,
                "lane": lane, "selected": selected, "legacy": legacy })
            );
            continue;
        }
        for lane in ["selected", "legacy"] {
            let bench = format!("ssr_public_{lane}_{id}");
            let fixture = format!("synthetic:ssr-static-selected/{id}");
            // Set legacy TLS outside the measured API window. Lane recording is
            // performed only in the separate fresh packet process, never here.
            let measure = || {
                let allocator = Allocator::new();
                let options = SsrCompilerOptions::default();
                let compile =
                    || core::hint::black_box(compile_ssr_with_options(&allocator, source, options));
                let (compiled, metrics, elapsed) = match mode.as_str() {
                    "instructions" => (instruction::measure(&bench, compile), None, None),
                    "heap" => {
                        let (value, metrics) = alloc::measure_returning(compile);
                        (value, metrics, None)
                    }
                    "wall" => {
                        let start = Instant::now();
                        let value = compile();
                        (value, None, Some(start.elapsed().as_nanos()))
                    }
                    _ => unreachable!("packet mode returns before windows"),
                };
                // Outputs and arena remain alive until all counters/timing stop.
                let (_, diagnostics, result) = compiled;
                let result = packet(diagnostics, result);
                if mode == "instructions" {
                    instruction::record(&bench, &fixture, "ssr-public-result");
                }
                println!(
                    "SSR_COST_WINDOW={}",
                    json!({ "id": id, "lane": lane,
                    "bench_id": bench, "packet": result, "elapsed_ns": elapsed,
                    "alloc_calls": metrics.map(|m| m.calls), "requested_bytes": Value::Null,
                    "peak_bytes": metrics.map(|m| m.peak_bytes_over_start) })
                );
            };
            if lane == "legacy" {
                with_legacy_lane(measure);
            } else {
                measure();
            }
        }
    }
}
