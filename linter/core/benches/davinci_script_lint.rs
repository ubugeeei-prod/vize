//! Instruction probes for whole-SFC linting under the presets that enable the
//! most script rules.
//!
//! Script rules dominate the cost of linting a script-heavy SFC: each one used
//! to walk the parsed program on its own. The measured window is one
//! `Linter::lint_sfc` call over a real component; construction stays outside.
//! The fixture is the shared harness `large.vue` (see its PROVENANCE.md).

use criterion::{Criterion, criterion_group};
use davinci_harness::stage::bench_stage_with_metrics;
use vize_linter::{LintPreset, Linter};
use vize_shared_lib::cstr;

const FIXTURE: &str = "fixture:.x/benchmarks/crates/davinci_harness/fixtures/large.vue";
const SOURCE: &str = match std::str::from_utf8(&LARGE.0) {
    Ok(source) => source,
    Err(_) => panic!("the fixture is UTF-8"),
};
const LARGE: &AlignedFixture<[u8]> = &AlignedFixture(*include_bytes!(
    "../../../.x/benchmarks/crates/davinci_harness/fixtures/large.vue"
));

/// Vector text searches cost more or less by where the text starts. A fixed
/// alignment keeps unrelated binary layout changes out of the counts.
#[repr(C, align(64))]
struct AlignedFixture<T: ?Sized>(T);

fn lint_large(criterion: &mut Criterion, id: &str, preset: LintPreset) {
    let linter = Linter::with_preset(preset);
    bench_stage_with_metrics(criterion, id, FIXTURE, |window| {
        window
            .measure(|| linter.lint_sfc(SOURCE, "large.vue"))
            .diagnostics
            .len()
    });
}

fn davinci_script_lint(criterion: &mut Criterion) {
    let opinionated = cstr!("patina_lint_sfc_large_opinionated");
    lint_large(criterion, &opinionated, LintPreset::Opinionated);
    let ecosystem = cstr!("patina_lint_sfc_large_ecosystem");
    lint_large(criterion, &ecosystem, LintPreset::Ecosystem);
}

criterion_group!(davinci_script_lint_group, davinci_script_lint);
davinci_harness::main!(davinci_script_lint_group);
