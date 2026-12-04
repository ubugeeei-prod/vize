//! Identical observer copied into both immutable source checkouts.
//! Latency uses the ordinary allocator; allocation measurements use a separate
//! binary. Neither binary is a shipping artifact or an isolated emit microbench.

use std::{hint::black_box, time::Instant};
use vize_l4::lang::tsrx::{CompileOptions, Compiled, Target, compile};

#[cfg(tsrx_observe_alloc)]
mod allocations;

fn module<const ERASE: bool>(name: &str, source: &str) -> Result<Compiled, String> {
    let result = compile(
        source,
        &CompileOptions {
            filename: name,
            target: Target::Dom,
            source_map: true,
            erase_types: ERASE,
        },
    )
    .map_err(|failure| format!("{name}: {:?}", failure.diagnostics))?;
    if result.map.is_none() {
        return Err(format!("missing requested map for {name}"));
    }
    Ok(result)
}

fn run<const ERASE: bool>(inputs: &[(String, String)], iterations: usize) -> Result<usize, String> {
    let mut bytes = 0;
    for _ in 0..iterations {
        for (name, source) in inputs {
            let compiled = module::<ERASE>(black_box(name), black_box(source))?;
            bytes += black_box(compiled.code.len());
        }
    }
    Ok(black_box(bytes))
}

fn observe<const ERASE: bool>(mode: &str, inputs: &[(String, String)]) -> Result<(), String> {
    match mode {
        "verify" => {
            let mut output = Vec::new();
            for (name, source) in inputs {
                let compiled = module::<ERASE>(name, source)?;
                output.push((name, compiled.code.as_str().to_owned(), compiled.map.map(|map| map.as_str().to_owned())));
            }
            println!(
                "{}",
                serde_json::to_string(&output).map_err(|error| error.to_string())?
            );
        }
        "cold" | "warm" => {
            let iterations = if mode == "warm" { 8 } else { 1 };
            if mode == "warm" {
                run::<ERASE>(inputs, 5)?;
            }
            let start = Instant::now();
            let bytes = run::<ERASE>(inputs, iterations)?;
            let nanos = start.elapsed().as_nanos();
            println!(
                "{}",
                serde_json::json!({ "mode": mode, "eraseTypes": ERASE, "iterations": iterations, "nanos": nanos, "bytes": bytes, "modules": inputs.len() })
            );
        }
        #[cfg(tsrx_observe_alloc)]
        "allocations" => {
            let mut output = Vec::new();
            for phase in ["cold", "warm"] {
                for (name, source) in inputs {
                    // Input loading, JSON serialization, vector growth and the
                    // test harness are outside the native compilation window.
                    let initial = allocations::begin();
                    let compiled = module::<ERASE>(name, source)?;
                    let stats = allocations::finish(initial);
                    black_box(&compiled);
                    drop(compiled);
                    output.push(serde_json::json!({
                        "name": name, "phase": phase, "eraseTypes": ERASE,
                        "initialLiveBytes": stats[0], "absolutePeakBytes": stats[1],
                        "incrementalPeakBytes": stats[2], "calls": stats[3], "requestedBytes": stats[4],
                    }));
                }
            }
            println!(
                "{}",
                serde_json::to_string(&output).map_err(|error| error.to_string())?
            );
        }
        _ => return Err(format!("unknown observer mode: {mode}")),
    }
    Ok(())
}

fn main() -> Result<(), String> {
    let args: Vec<_> = std::env::args().collect();
    let mode = args.get(1).ok_or("missing observation mode")?;
    let input = args.get(2).ok_or("missing immutable input file")?;
    let inputs: Vec<(String, String)> =
        serde_json::from_slice(&std::fs::read(input).map_err(|error| error.to_string())?)
            .map_err(|error| error.to_string())?;
    if inputs.len() != 36 {
        return Err("expected the original 30 modules and six small-map controls".into());
    }
    match args.get(3).map(String::as_str).unwrap_or("false") {
        "false" => observe::<false>(mode, &inputs),
        "true" => observe::<true>(mode, &inputs),
        other => Err(format!("unknown eraseTypes variant: {other}")),
    }
}
