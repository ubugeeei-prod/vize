use std::{env, fs, hint::black_box, path::Path, time::Instant};
use vize_l4::lang::tsrx::{CompileOptions, Target, compile};

fn main() {
    let args: Vec<_> = env::args().collect();
    let root = Path::new(&args[2]);
    let files: Vec<_> = if matches!(args[3].as_str(), "no-props" | "unused-props") {
        vec![root.parent().unwrap().join("syntax-empty-container.tsrx")]
    } else {
        fs::read_dir(root).unwrap().map(Result::unwrap).map(|entry| entry.path()).collect()
    };
    let mut inputs: Vec<_> = files.into_iter()
        .filter(|file| file.extension().is_some_and(|extension| extension == "tsrx"))
        .filter(|file| matches!(args[3].as_str(), "all" | "no-props" | "unused-props") || file.file_stem().unwrap() == "empty")
        .map(|file| {
            let name = file.file_stem().unwrap().to_str().unwrap().to_owned();
            let source = fs::read_to_string(file).unwrap();
            let source = if args[3] == "unused-props" {
                assert_eq!(source.matches("A()").count(), 1);
                source.replacen("A()", "A(props)", 1)
            } else {
                source
            };
            (name, source)
        })
        .collect();
    inputs.sort();
    assert!(!inputs.is_empty());
    let output = |name: &str, source: &str| {
        compile(
            black_box(source),
            &CompileOptions {
                filename: name,
                target: Target::Dom,
                source_map: false,
                erase_types: false,
            },
        )
        .unwrap_or_else(|failure| panic!("{name}: {:?}", failure.diagnostics))
        .code
    };
    if args[1] == "packet" {
        let rows: Vec<_> = inputs
            .iter()
            .map(|(name, source)| {
                serde_json::json!({ "name": name, "code": output(name, source).as_str() })
            })
            .collect();
        println!("{}", serde_json::to_string(&rows).unwrap());
        return;
    }
    let iterations: usize = args[4].parse().unwrap();
    for _ in 0..100 {
        for (name, source) in &inputs {
            black_box(output(name, source));
        }
    }
    let started = Instant::now();
    let mut emitted_bytes = 0usize;
    for _ in 0..iterations {
        for (name, source) in &inputs {
            emitted_bytes += black_box(output(name, source)).len();
        }
    }
    let elapsed_ns = started.elapsed().as_nanos();
    let smaps = fs::read_to_string("/proc/self/smaps_rollup").unwrap();
    let memory = |name: &str| -> u64 {
        smaps.lines().find_map(|line| {
            line.strip_prefix(name).map(|value| {
                value.split_whitespace().next().unwrap().parse().unwrap()
            })
        }).unwrap()
    };
    println!(
        "{}",
        serde_json::json!({
            "elapsed_ns": elapsed_ns,
            "resident_rss_kib": memory("Rss:"),
            "private_dirty_kib": memory("Private_Dirty:"),
            "anonymous_kib": memory("Anonymous:"),
            "iterations": iterations,
            "modules": inputs.len(),
            "emitted_bytes": emitted_bytes,
        })
    );
}
