//! Separate countercases; the original three measurement modules stay frozen.

use super::*;
use std::{hint::black_box, time::Instant};
use vize_patina::{Fix, LintDiagnostic, TextEdit};

fn original(document: &AutofixDocument<'_>) -> Option<String> {
    let (source, result) = document.parts();
    apply_lint_fixes(source, result)
}

fn versioned(document: &AutofixDocument<'_>) -> Option<String> {
    document.apply_fixes()
}

fn profile(label: &str, source: &str, edits: Vec<TextEdit>) {
    let messages = vec![
        LintDiagnostic::warn("test/emission", "fixture", 0, 0)
            .with_fix(Fix::with_edits("edits", edits)),
    ];
    let result = LintResult {
        filename: "a.vue".into(),
        warning_count: messages.len(),
        error_count: 0,
        diagnostics: messages,
    };
    compare(source, &result);
    let mut document = AutofixDocument::new(std::path::Path::new("a.vue"), source.into());
    let mut fixture_result = Some(result);
    document.produce(&mut |_, _| fixture_result.take().expect("one controlled producer call"));
    // Same original application window: 31 alternating pairs, 256 operations,
    // actual owner retained outside timing, no discarded samples or retries.
    let time = |operation: fn(&AutofixDocument<'_>) -> Option<String>| {
        let start = Instant::now();
        for _ in 0..256 {
            black_box(operation(black_box(&document)));
        }
        start.elapsed().as_nanos() / 256
    };
    let mut old = vec![];
    let mut new = vec![];
    let mut ratios = vec![];
    time(original);
    time(versioned);
    for i in 0..31 {
        let (a, b) = if i % 2 == 0 {
            (time(original), time(versioned))
        } else {
            let b = time(versioned);
            (time(original), b)
        };
        old.push(a);
        new.push(b);
        ratios.push(b as f64 / a as f64);
    }
    for (pair, (a, b)) in old.iter().zip(&new).enumerate() {
        let first = if pair % 2 == 0 {
            "original"
        } else {
            "selected"
        };
        eprintln!(
            "sample {label} pair={pair} first={first} iterations=256 original_ns={a} selected_ns={b} selected_over_original={:.6}",
            *b as f64 / *a as f64
        );
    }
    old.sort_unstable();
    new.sort_unstable();
    ratios.sort_by(f64::total_cmp);
    eprintln!(
        "{label}: original_p50_ns={} selected_p50_ns={} original_p95_ns={} selected_p95_ns={} median_ratio={:.3}",
        old[15], new[15], old[29], new[29], ratios[15]
    );
}

#[test]
#[ignore = "separate original-window countercases for checked edit emission"]
fn paired_edit_emission_controls() {
    let dense = "x".repeat(512);
    profile(
        "dense 512B byte",
        &dense,
        (0..512)
            .map(|index| TextEdit::replace(index, index + 1, "y"))
            .collect(),
    );
    let long = "x".repeat(1024 * 1024);
    let first = 349_525;
    let second = 699_050;
    profile(
        "dense 1MiB long",
        &long,
        vec![
            TextEdit::replace(0, first, "y".repeat(first as usize)),
            TextEdit::replace(first, second, "y".repeat((second - first) as usize)),
            TextEdit::replace(
                second,
                long.len() as u32,
                "y".repeat(long.len() - second as usize),
            ),
        ],
    );
    let unicode = "αβγδ".repeat(64);
    profile(
        "Unicode 3",
        &unicode,
        vec![
            TextEdit::replace(0, 2, "Ω"),
            TextEdit::replace(128, 130, "Ω"),
            TextEdit::replace(510, 512, "Ω"),
        ],
    );
    profile(
        "empty insertions 128",
        "0123456789abcdef01234567",
        (0..128).map(|_| TextEdit::insert(0, "")).collect(),
    );
}
