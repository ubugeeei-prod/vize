use super::Linter;
use std::{fs, hint::black_box, time::Instant};

#[test]
#[ignore = "complete original HTML public-entry packets and paired timings"]
fn standalone_html_profile() {
    let paths: Vec<String> = serde_json::from_str(
        &fs::read_to_string(std::env::var_os("VIZE_HTML_MANIFEST").unwrap()).unwrap(),
    )
    .unwrap();
    let inputs: Vec<_> = paths
        .iter()
        .map(|path| {
            (
                path,
                davinci_test_support::corpus::read_corpus_source(std::path::Path::new(path)),
            )
        })
        .collect();
    let group = std::env::var("VIZE_HTML_GROUP").unwrap_or_else(|_| "all".into());
    let inputs: Vec<_> = inputs.into_iter().filter(|(_, source)| group != "small" || source.len() < 50_000).collect();
    let preset = std::env::var("VIZE_HTML_PRESET").unwrap();
    let linter = if preset == "all" {
        Linter::with_all()
    } else {
        Linter::with_preset(crate::preset::LintPreset::parse(&preset).unwrap())
    };
    let packets: Vec<_> = inputs
        .iter()
        .map(|(path, source)| {
            serde_json::json!({"path":path,"source":source.as_str(),
            "packet":format!("{:?}",linter.lint_standalone_html(source,path))})
        })
        .collect();
    let repeats = if group == "small" { 3 } else { 1 };
    for _ in 0..3 {
        for (path, source) in &inputs {
            black_box(linter.lint_standalone_html(black_box(source), black_box(path)));
        }
    }
    let mut samples = Vec::new();
    for _ in 0..9 {
        let started = Instant::now();
        for _ in 0..repeats {
            for (path, source) in &inputs {
                black_box(linter.lint_standalone_html(black_box(source), black_box(path)));
            }
        }
        samples.push(started.elapsed().as_nanos());
    }
    let per_file: Vec<_> = if group == "all" {
        inputs.iter().map(|(path, source)| {
            let repeats = 10;
            let mut times = Vec::new();
            for _ in 0..3 {
                let started = Instant::now();
                for _ in 0..repeats {
                    black_box(linter.lint_standalone_html(black_box(source), black_box(path)));
                }
                times.push(started.elapsed().as_nanos());
            }
            serde_json::json!({"path": path, "iterations": repeats, "samplesNs": times})
        }).collect()
    } else { Vec::new() };
    fs::write(
        std::env::var_os("VIZE_HTML_OUTPUT").unwrap(),
        serde_json::to_vec(&serde_json::json!({"preset":preset,"files":inputs.len(),
            "iterations":repeats,"samplesNs":samples,"packets":packets,"perFile":per_file}))
        .unwrap(),
    )
    .unwrap();
}
