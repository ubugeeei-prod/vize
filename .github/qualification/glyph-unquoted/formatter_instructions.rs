//! Instruction probes of the four original public formatter routines.
//!
//! Original Criterion source and its inputs remain unchanged. These copied
//! input bodies are qualified against that complete immutable source owner.
//! StageWindow measures the full public call and unwrap, before result drop;
//! options and the reused allocator are outside the measured window.
//! Copied input bytes have a fixed cache-line alignment so unrelated binary
//! layout changes do not move borrowed template slices between search paths.
#![expect(
    clippy::unwrap_used,
    reason = "the bench unwraps original known-good fixtures"
)]

use std::hint::black_box;

use criterion::{Criterion, criterion_group};
use davinci_harness::{alloc, instruction, stage::bench_stage_with_metrics};
use serde_json::json;
use vize_glyph::{
    Allocator, FormatOptions, FormatResult, format_script, format_sfc, format_sfc_with_allocator,
    format_template,
};

#[repr(C, align(64))]
struct AlignedFixture<const N: usize>([u8; N]);

impl<const N: usize> AlignedFixture<N> {
    fn as_str(&'static self) -> &'static str {
        assert!(self.0.as_ptr().addr().is_multiple_of(64));
        std::str::from_utf8(&self.0).expect("original formatter fixture must be UTF-8")
    }
}

static SIMPLE_SFC: AlignedFixture<454> =
    AlignedFixture(*include_bytes!("fixtures/formatter/simple-sfc.txt"));
static LARGE_SCRIPT: AlignedFixture<1083> =
    AlignedFixture(*include_bytes!("fixtures/formatter/large-script.txt"));
static COMPLEX_TEMPLATE: AlignedFixture<1279> =
    AlignedFixture(*include_bytes!("fixtures/formatter/complex-template.txt"));

static UNQUOTED: AlignedFixture<233> =
    AlignedFixture(*include_bytes!("fixtures/formatter/unquoted-eight.txt"));
static QUOTED: AlignedFixture<249> =
    AlignedFixture(*include_bytes!("fixtures/formatter/quoted-eight.txt"));
const UNQUOTED_EXPECTED: &str = include_str!("fixtures/formatter/unquoted-eight.expected.txt");
const QUOTED_EXPECTED: &str = include_str!("fixtures/formatter/quoted-eight.expected.txt");

// Inspect the actual public return value only after the measurement ends.
trait ObservedOutput {
    fn code(&self) -> &str;
    fn changed(&self) -> Option<bool>;
}
impl ObservedOutput for FormatResult {
    fn code(&self) -> &str {
        self.code.as_str()
    }
    fn changed(&self) -> Option<bool> {
        Some(self.changed)
    }
}
impl ObservedOutput for vize_l0::String {
    fn code(&self) -> &str {
        self.as_str()
    }
    fn changed(&self) -> Option<bool> {
        None
    }
}
fn packet<T: ObservedOutput>(id: &str, source: &str, output: &T) {
    if instruction::requested() {
        println!(
            "{}",
            json!({"id":id,"source":source,"output":output.code(),"changed":output.changed()})
        );
    }
}

fn original_sfc(c: &mut Criterion) {
    let source = SIMPLE_SFC.as_str();
    let options = FormatOptions::default();
    bench_stage_with_metrics(
        c,
        "formatter_sfc_simple",
        "crates/vize_glyph/benches/fixtures/formatter/simple-sfc.txt",
        |window| {
            let output =
                window.measure(|| format_sfc(black_box(source), black_box(&options)).unwrap());
            packet("formatter_sfc_simple", source, &output);
            output
        },
    );
}

fn original_sfc_reuse(c: &mut Criterion) {
    let source = SIMPLE_SFC.as_str();
    let options = FormatOptions::default();
    let allocator = Allocator::with_capacity(8192);
    bench_stage_with_metrics(
        c,
        "formatter_sfc_reuse",
        "crates/vize_glyph/benches/fixtures/formatter/simple-sfc.txt",
        |window| {
            let output = window.measure(|| {
                format_sfc_with_allocator(
                    black_box(source),
                    black_box(&options),
                    black_box(&allocator),
                )
                .unwrap()
            });
            packet("formatter_sfc_reuse", source, &output);
            output
        },
    );
}

fn original_script(c: &mut Criterion) {
    let source = LARGE_SCRIPT.as_str();
    let options = FormatOptions::default();
    bench_stage_with_metrics(
        c,
        "formatter_script_large",
        "crates/vize_glyph/benches/fixtures/formatter/large-script.txt",
        |window| {
            let output =
                window.measure(|| format_script(black_box(source), black_box(&options)).unwrap());
            packet("formatter_script_large", source, &output);
            output
        },
    );
}

fn original_template(c: &mut Criterion) {
    let source = COMPLEX_TEMPLATE.as_str();
    let options = FormatOptions::default();
    bench_stage_with_metrics(
        c,
        "formatter_template_complex",
        "crates/vize_glyph/benches/fixtures/formatter/complex-template.txt",
        |window| {
            let output =
                window.measure(|| format_template(black_box(source), black_box(&options)).unwrap());
            packet("formatter_template_complex", source, &output);
            output
        },
    );
}

fn old_valid(c: &mut Criterion, id: &str, fixture: &str, source: &'static str, expected: &str) {
    let options = FormatOptions::default();
    bench_stage_with_metrics(c, id, fixture, |window| {
        let output = window.measure(|| format_sfc(black_box(source), black_box(&options)).unwrap());
        assert_eq!(
            output.code.as_str(),
            expected,
            "separately frozen complete baseline output"
        );
        assert_eq!(
            output.changed,
            expected != source,
            "actual complete SFC return flag"
        );
        packet(id, source, &output);
        output
    });
}
fn unquoted(c: &mut Criterion) {
    old_valid(
        c,
        "formatter_sfc_unquoted_old_valid",
        "crates/vize_glyph/benches/fixtures/formatter/unquoted-eight.txt",
        UNQUOTED.as_str(),
        UNQUOTED_EXPECTED,
    );
}
fn quoted(c: &mut Criterion) {
    old_valid(
        c,
        "formatter_sfc_quoted_control",
        "crates/vize_glyph/benches/fixtures/formatter/quoted-eight.txt",
        QUOTED.as_str(),
        QUOTED_EXPECTED,
    );
}

// Allocation-only companion of the same full public return windows. It never
// constructs Criterion or records wall samples; output/drop are outside counts.
fn allocation<T: ObservedOutput>(
    id: &str,
    source: &str,
    expected: Option<&str>,
    operation: impl FnOnce() -> T,
) {
    let before = alloc::stats();
    let (output, measured) = alloc::measure_returning(operation);
    let measured = measured.expect("the existing counting mimalloc is installed");
    let after = alloc::stats();
    let retained = after
        .live_bytes
        .checked_sub(before.live_bytes)
        .expect("owned return retains storage");
    assert!(measured.calls > 0 && measured.peak_bytes_over_start > 0 && retained > 0);
    if let Some(expected) = expected {
        assert_eq!(
            output.code(),
            expected,
            "separately frozen complete baseline output"
        );
        assert_eq!(
            output.changed(),
            Some(expected != source),
            "actual complete SFC return flag"
        );
    }
    println!(
        "{}",
        json!({"id":id,"source":source,"output":output.code(),"changed":output.changed(),"allocationCalls":measured.calls,"peakBytes":measured.peak_bytes_over_start,"retainedBytes":retained})
    );
}
fn allocation_probes() {
    let options = FormatOptions::default();
    let source = SIMPLE_SFC.as_str();
    allocation("formatter_sfc_simple", source, None, || {
        format_sfc(black_box(source), black_box(&options)).unwrap()
    });
    let allocator = Allocator::with_capacity(8192);
    allocation("formatter_sfc_reuse", source, None, || {
        format_sfc_with_allocator(
            black_box(source),
            black_box(&options),
            black_box(&allocator),
        )
        .unwrap()
    });
    let source = LARGE_SCRIPT.as_str();
    allocation("formatter_script_large", source, None, || {
        format_script(black_box(source), black_box(&options)).unwrap()
    });
    let source = COMPLEX_TEMPLATE.as_str();
    allocation("formatter_template_complex", source, None, || {
        format_template(black_box(source), black_box(&options)).unwrap()
    });
    let source = UNQUOTED.as_str();
    allocation(
        "formatter_sfc_unquoted_old_valid",
        source,
        Some(UNQUOTED_EXPECTED),
        || format_sfc(black_box(source), black_box(&options)).unwrap(),
    );
    let source = QUOTED.as_str();
    allocation(
        "formatter_sfc_quoted_control",
        source,
        Some(QUOTED_EXPECTED),
        || format_sfc(black_box(source), black_box(&options)).unwrap(),
    );
}
criterion_group!(
    probes,
    original_sfc,
    original_sfc_reuse,
    original_script,
    original_template,
    unquoted,
    quoted
);
#[global_allocator]
static GLOBAL: alloc::CountingAllocator = alloc::CountingAllocator::mimalloc();
fn main() {
    instruction::initialize();
    alloc::mark_installed();
    davinci_harness::rss::capture_baseline();
    if std::env::args().nth(1).as_deref() == Some("allocations") {
        assert!(!instruction::requested());
        allocation_probes();
        return;
    }
    assert!(
        instruction::requested(),
        "this qualification runs allocation-only or real Callgrind, never wall sampling"
    );
    probes();
    Criterion::default().configure_from_args().final_summary();
}
