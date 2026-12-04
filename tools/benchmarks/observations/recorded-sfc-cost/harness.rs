//! Supplementary whole-SFC observer; fixture I/O and packet serialization stay outside cost windows.

use serde::Deserialize;
use serde_json::{Value, json};
use std::{hint::black_box, time::Instant};
use vize_atelier_core::{CodegenOptions, TemplateSyntaxMode, options::CustomElementMatcher};
use vize_atelier_sfc::{
    SfcCompileExperimentalOptions, SfcCompileOptions, SfcCompileResult, SfcParseOptions,
    SfcScriptOutputMode, compile_sfc_for_adapter_with_project, parse_sfc,
};
use vize_l0::profiler::global_profiler;

#[cfg(recorded_sfc_alloc)]
mod allocations;

#[derive(Deserialize)]
struct Input {
    id: String,
    filename: String,
    source: String,
    mode: String,
}

// This stable symbol surrounds option construction, parse_sfc, full adapter
// compilation and descriptor destruction, including all native callees. The
// returned result's destruction and serialization are outside every window.
// The options mirror tests/recorded_template_maps.rs::compile without a
// compatibility override, stage capture, or enabled profiler.
#[unsafe(no_mangle)]
#[inline(never)]
fn recorded_sfc_compile(input: &Input) -> Result<SfcCompileResult, String> {
    let mut options = SfcCompileOptions {
        parse: SfcParseOptions {
            filename: input.filename.as_str().into(),
            ..Default::default()
        },
        ..Default::default()
    };
    options.template.compiler_options = Some(vize_atelier_dom::DomCompilerOptions {
        source_map: true,
        ..Default::default()
    });
    let descriptor = parse_sfc(&input.source, options.parse.clone())
        .map_err(|error| format!("parse: {}", error.message))?;
    let mode = match input.mode.as_str() {
        "inline" => SfcScriptOutputMode::InlineTemplate,
        "separate" => SfcScriptOutputMode::SeparateTemplate,
        _ => return Err("foreign adapter mode".into()),
    };
    compile_sfc_for_adapter_with_project(
        &descriptor,
        options,
        TemplateSyntaxMode::Standard,
        CustomElementMatcher::default(),
        CodegenOptions {
            source_map: true,
            ..Default::default()
        },
        mode,
        SfcCompileExperimentalOptions::default(),
        false,
        None,
    )
    .map_err(|error| format!("compile: {}", error.message))
}

fn packet(input: &Input, result: &Result<SfcCompileResult, String>) -> Result<Value, String> {
    let diagnostics = result
        .as_ref()
        .ok()
        .map(|result| format!("{:?} {:?}", result.errors, result.warnings));
    Ok(json!({"id": input.id, "diagnostics": diagnostics,
        "result": serde_json::to_value(result).map_err(|error| error.to_string())?}))
}

fn invoke(input: &Input) {
    drop(black_box(recorded_sfc_compile(black_box(input))));
}

fn main() -> Result<(), String> {
    let args: Vec<_> = std::env::args().collect();
    let mode = args.get(1).ok_or("missing observer mode")?;
    let inputs: Vec<Input> = serde_json::from_slice(
        &std::fs::read(args.get(2).ok_or("missing immutable input")?)
            .map_err(|error| error.to_string())?,
    )
    .map_err(|error| error.to_string())?;
    if inputs.len() != 12 {
        return Err("expected six fixed SFCs in both adapter modes".into());
    }
    let profiler = global_profiler();
    profiler.disable();
    profiler.clear();
    let output = match mode.as_str() {
        "verify" => {
            let mut packets = Vec::new();
            for input in &inputs {
                let result = recorded_sfc_compile(input);
                packets.push(packet(input, &result)?);
            }
            json!(packets)
        }
        "recording" => {
            let mut proofs = Vec::new();
            for input in &inputs {
                profiler.clear();
                profiler.enable();
                let result = recorded_sfc_compile(input);
                let counters = profiler.counter_summary();
                profiler.disable();
                profiler.clear();
                let recorded = counters
                    .entries
                    .iter()
                    .filter(|entry| entry.name == "atelier.dom.template.recorded_map")
                    .map(|entry| entry.total)
                    .sum::<u64>();
                let entries: Vec<_> = counters
                    .entries
                    .iter()
                    .map(|entry| json!({"name": entry.name, "total": entry.total}))
                    .collect();
                proofs.push(json!({"id": input.id, "recordedMaps": recorded,
                    "counters": entries, "packet": packet(input, &result)?}));
            }
            json!(proofs)
        }
        #[cfg(recorded_sfc_alloc)]
        "allocations" => {
            let mut rows = Vec::new();
            for phase in ["cold", "warm"] {
                for input in &inputs {
                    let initial = allocations::begin();
                    let result = recorded_sfc_compile(input);
                    let stats = allocations::finish(initial);
                    black_box(&result);
                    drop(result);
                    rows.push(json!({"id": input.id, "phase": phase,
                        "initialLiveBytes": stats[0], "absolutePeakBytes": stats[1],
                        "incrementalPeakBytes": stats[2], "calls": stats[3],
                        "requestedBytes": stats[4]}));
                }
            }
            json!(rows)
        }
        "latency" | "instructions" => {
            let index: usize = args
                .get(3)
                .ok_or("missing case index")?
                .parse()
                .map_err(|_| "invalid case index")?;
            let input = inputs.get(index).ok_or("foreign case index")?;
            let phase = args.get(4).ok_or("missing phase")?;
            let (warmups, iterations) = match phase.as_str() {
                "cold" => (0, 1),
                "warm" if mode == "latency" => (5, 16),
                "warm" => (5, 8),
                _ => return Err("foreign phase".into()),
            };
            for _ in 0..warmups {
                invoke(input);
            }
            let mut nanos = Vec::new();
            for _ in 0..iterations {
                if mode == "latency" {
                    let start = Instant::now();
                    let result = black_box(recorded_sfc_compile(black_box(input)));
                    let elapsed = start.elapsed().as_nanos();
                    black_box(&result);
                    drop(result);
                    nanos.push(u64::try_from(elapsed).map_err(|_| "duration overflow")?);
                } else {
                    invoke(input);
                }
            }
            json!({"id": input.id, "mode": mode, "phase": phase,
                "warmupCalls": warmups, "measuredCalls": iterations, "nanos": nanos})
        }
        _ => return Err("unknown observer mode".into()),
    };
    println!(
        "{}",
        serde_json::to_string(&output).map_err(|error| error.to_string())?
    );
    Ok(())
}
