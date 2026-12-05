//! Diagnostic timer, injected identically as an untracked glyph example.
use serde_json::json;
use std::hint::black_box;
use std::io::{self, BufRead, Write};
use std::time::Instant;
use vize_glyph::{FormatOptions, format_sfc};

fn memory() -> serde_json::Value {
    let status = std::fs::read_to_string("/proc/self/status").unwrap_or_default();
    let value = |key: &str| {
        status.lines().find_map(|line| {
            line.strip_prefix(key)?.split_whitespace().next()?.parse::<u64>().ok()
        })
    };
    json!({"rss_kib": value("VmRSS:"), "hwm_kib": value("VmHWM:")})
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let emit = args.first().is_some_and(|value| value == "--emit");
    let offset = usize::from(emit);
    let source = std::fs::read_to_string(args.get(offset).ok_or("missing input")?)?;
    let output_path = args.get(offset + 1).ok_or("missing output")?;
    let options = FormatOptions {
        vue_indent_script_and_style: true,
        ..FormatOptions::default()
    };
    if emit {
        std::fs::write(output_path, format_sfc(&source, &options)?.code.as_str())?;
        return Ok(());
    }
    let expected = std::fs::read_to_string(output_path)?;
    let mut stdout = io::BufWriter::new(io::stdout().lock());
    for command in io::stdin().lock().lines() {
        let count = command?.parse::<usize>()?;
        if !(1..=1024).contains(&count) {
            return Err("invalid batch count".into());
        }
        let mut elapsed_ns = Vec::with_capacity(count);
        for _ in 0..count {
            let start = Instant::now();
            let result = black_box(format_sfc(black_box(source.as_str()), black_box(&options)));
            let elapsed = start.elapsed().as_nanos();
            let result = result?;
            if result.code.as_str() != expected {
                return Err("complete output differs from paired oracle".into());
            }
            elapsed_ns.push(elapsed);
            // Equality, result destruction, RSS and transport are outside timing.
        }
        serde_json::to_writer(&mut stdout, &json!({
            "elapsed_ns": elapsed_ns, "memory": memory(),
            "output_bytes": expected.len(),
        }))?;
        stdout.write_all(b"\n")?;
        stdout.flush()?;
    }
    Ok(())
}
