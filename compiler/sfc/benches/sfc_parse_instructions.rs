//! Template-only parsing compared with the retained parser on identical bytes.
#![expect(clippy::expect_used, reason = "benchmarks abort on fixture errors")]

use criterion::{Criterion, criterion_group};
use vize_compiler_sfc::{SfcParseOptions, parse_sfc};

const FIXTURE: &str = "compiler/sfc/tests/fixtures/template-only-bench.vue";

/// Vector searches take a different number of steps when their input starts at
/// another offset, so the place the linker picks must not decide the count.
#[repr(align(64))]
struct Aligned<T: ?Sized>(T);
static BYTES: &Aligned<[u8]> =
    &Aligned(*include_bytes!("../tests/fixtures/template-only-bench.vue"));
static SOURCE: &str = match std::str::from_utf8(&BYTES.0) {
    Ok(source) => source,
    Err(_) => panic!("the fixture is UTF-8"),
};

fn template_only(c: &mut Criterion) {
    davinci_harness::bench_with_metrics(c, "sfc_parse_template_only", FIXTURE, || {
        parse_sfc(SOURCE, SfcParseOptions::default()).expect("native template descriptor")
    });
    davinci_harness::bench_with_metrics(c, "sfc_parse_template_only_retained", FIXTURE, || {
        vize_semantic::sfc::parse_sfc(SOURCE, SfcParseOptions::default())
            .expect("retained template descriptor")
    });
}

criterion_group!(benches, template_only);
davinci_harness::main!(benches);
