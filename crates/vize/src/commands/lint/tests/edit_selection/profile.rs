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
    profile_samples(label, ITERATIONS, time);
}

fn profile_samples(
    label: &str,
    iterations: usize,
    time: impl Fn(fn(&str, &LintResult) -> Option<String>) -> f64,
) {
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
            "sample {label} pair={pair} first={first} iterations={iterations} original_ns={a:.3} selected_ns={b:.3} selected_over_original={:.6}",
            *b / *a
        );
    }
    for (pair, (first, second)) in controls.iter().enumerate() {
        eprintln!(
            "control {label} pair={pair} iterations={iterations} first_ns={first:.3} second_ns={second:.3} same_over_same={:.6}",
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
    // Three valid edits leave the fixed slices; four fill the first owned spill.
    // Keep the output inline to isolate selection and the small output builder.
    for count in [3, 4] {
        let edits = (0..count)
            .rev()
            .map(|index| TextEdit::replace(index * 3, index * 3 + 1, "x"))
            .collect();
        profile(
            &vize_l0::cstr!("{count} inline reversed"),
            "one short source",
            fixture(edits),
        );
    }
    let source = "0123456789".repeat(128);
    for count in [16, 128] {
        let mut edits = Vec::new();
        for i in (0..count).rev() {
            edits.push(TextEdit::replace(i * 10, i * 10 + 1, "updated"));
        }
        profile(&vize_l0::cstr!("{count} reversed"), &source, fixture(edits));
    }
}

#[test]
#[ignore = "paired optimized comparison with deterministically interleaved batch sizes"]
fn paired_fix_batches_mixed() {
    let mut batches = Vec::new();
    for (kind, copies) in [
        (0, 64),
        (1, 64),
        (2, 16),
        (3, 128),
        (4, 96),
        (16, 24),
        (128, 8),
    ] {
        for _ in 0..copies {
            let source = if kind == 2 {
                "αβ".to_owned()
            } else if kind >= 16 {
                "0123456789".repeat(128)
            } else {
                "one short source".to_owned()
            };
            let diagnostics = match kind {
                0 => vec![],
                1 => vec![LintDiagnostic::warn("test/no-fix", "fixture", 0, 3)],
                2 => fixture(vec![TextEdit::replace(0, 1, "a")]),
                3 => fixture(vec![TextEdit::replace(0, 3, "a")]),
                4 => fixture(vec![
                    TextEdit::insert(0, "!"),
                    TextEdit::replace(4, 9, "longer"),
                ]),
                count => fixture(
                    (0..count)
                        .rev()
                        .map(|i| TextEdit::replace(i * 10, i * 10 + 1, "updated"))
                        .collect(),
                ),
            };
            let result = LintResult {
                filename: "mixed.vue".into(),
                warning_count: diagnostics.len(),
                error_count: 0,
                diagnostics,
            };
            compare(&source, &result);
            batches.push((source, result));
        }
    }
    // The fixed seed and corpus order are independent of which implementation runs first.
    let mut state = 0x6876_u64;
    for i in (1..batches.len()).rev() {
        state = state
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1);
        batches.swap(i, (state as usize) % (i + 1));
    }
    const ROUNDS: usize = 128;
    let iterations = ROUNDS * batches.len();
    eprintln!(
        "mixed corpus: empty=64 no-fix=64 invalid=16 one=128 two=96 reversed16=24 reversed128=8 seed=0x6876 batches={}",
        batches.len()
    );
    profile_samples("mixed", iterations, |operation| {
        let start = Instant::now();
        for _ in 0..ROUNDS {
            for (source, result) in &batches {
                black_box(operation(black_box(source), black_box(result)));
            }
        }
        start.elapsed().as_nanos() as f64 / iterations as f64
    });
}
