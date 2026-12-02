use super::*;
use std::{hint::black_box, time::Instant};
use vize_patina::{Fix, LintDiagnostic, TextEdit};

fn fixture(edits: Vec<TextEdit>) -> Vec<LintDiagnostic> {
    vec![
        LintDiagnostic::warn("test/selection", "fixture", 0, 0)
            .with_fix(Fix::with_edits("edits", edits)),
    ]
}

fn profile(label: &str, source: &str, messages: Vec<LintDiagnostic>) {
    let result = LintResult {
        filename: "a.vue".into(),
        warning_count: messages.len(),
        error_count: 0,
        diagnostics: messages,
    };
    compare(source, &result);
    const ITERATIONS: usize = 32_768;
    let time = |operation: fn(&str, &LintResult) -> Option<String>| {
        let start = Instant::now();
        for _ in 0..ITERATIONS {
            black_box(operation(black_box(source), black_box(&result)));
        }
        start.elapsed().as_nanos() as f64 / ITERATIONS as f64
    };
    let mut old = vec![];
    let mut new = vec![];
    let mut ratios = vec![];
    let mut controls = vec![];
    time(original);
    time(selected);
    for i in 0..31 {
        let (a, b) = if i % 2 == 0 {
            (time(original), time(selected))
        } else {
            let b = time(selected);
            (time(original), b)
        };
        old.push(a);
        new.push(b);
        ratios.push(b / a);
        let first = time(original);
        let second = time(original);
        controls.push((first, second));
    }
    for (pair, (a, b)) in old.iter().zip(&new).enumerate() {
        let first = if pair % 2 == 0 {
            "original"
        } else {
            "selected"
        };
        eprintln!(
            "sample {label} pair={pair} first={first} iterations={ITERATIONS} original_ns={a:.3} selected_ns={b:.3} selected_over_original={:.6}",
            *b / *a
        );
    }
    for (pair, (first, second)) in controls.iter().enumerate() {
        eprintln!(
            "control {label} pair={pair} iterations={ITERATIONS} first_ns={first:.3} second_ns={second:.3} same_over_same={:.6}",
            second / first
        );
    }
    let mut control_ratios: Vec<_> = controls.iter().map(|(a, b)| b / a).collect();
    control_ratios.sort_by(f64::total_cmp);
    eprintln!("control {label}: median_ratio={:.6}", control_ratios[15]);
    old.sort_by(f64::total_cmp);
    new.sort_by(f64::total_cmp);
    ratios.sort_by(f64::total_cmp);
    eprintln!(
        "{label}: original_p50_ns={:.3} selected_p50_ns={:.3} original_p95_ns={:.3} selected_p95_ns={:.3} median_ratio={:.3}",
        old[15], new[15], old[29], new[29], ratios[15]
    );
}

#[test]
#[ignore = "paired optimized comparison of the real CLI application with a versioned selection"]
fn paired_fix_batches() {
    profile("empty", "one short source", vec![]);
    profile(
        "no-fix",
        "one short source",
        vec![LintDiagnostic::warn("test/no-fix", "fixture", 0, 3)],
    );
    profile("invalid", "αβ", fixture(vec![TextEdit::replace(0, 1, "a")]));
    profile(
        "one",
        "one short source",
        fixture(vec![TextEdit::replace(0, 3, "a")]),
    );
    profile(
        "two",
        "one short source",
        fixture(vec![
            TextEdit::insert(0, "!"),
            TextEdit::replace(4, 9, "longer"),
        ]),
    );
    let source = "0123456789".repeat(128);
    for count in [16, 128] {
        let mut edits = Vec::new();
        for i in (0..count).rev() {
            edits.push(TextEdit::replace(i * 10, i * 10 + 1, "updated"));
        }
        profile(&vize_l0::cstr!("{count} reversed"), &source, fixture(edits));
    }
}
