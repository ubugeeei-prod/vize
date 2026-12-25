//! Davinci microbenches: descriptor-level Croquis analysis over the P0-2
//! fixture ladder.
//!
//! Run with: cargo bench -p vize_semantic --bench davinci
//!
//! The measured entry point is the exact orchestration the compiler, linter,
//! and type checker call: `vize_compiler_sfc::croquis::analyze_sfc_descriptor`
//! in its `SfcCroquisOptions::full()` and `::for_compile()` presets. SFC block
//! splitting and template parsing happen once per fixture outside the timed
//! window, so the numbers isolate analysis cost (script analysis + template
//! scope walk + finish), not parsing. The default dialect flags apply
//! (no Options-API resolution, no legacy Vue 2 helpers); medium.vue is an
//! Options-API component and its script takes the plain-script path here,
//! which is the same treatment the standard Vue 3 pipeline gives it
//! without dialect hints.
#![expect(clippy::expect_used, reason = "tests assert by panicking")]

use criterion::{Criterion, criterion_group};
use davinci_harness::fixtures::LADDER;
use vize_carton::{Allocator, cstr};
use vize_compiler_sfc::croquis::{SfcCroquisOptions, analyze_sfc_descriptor};
use vize_compiler_sfc::{SfcParseOptions, parse_sfc};
use vize_parser::Parser;

fn davinci(criterion: &mut Criterion) {
    for fixture in &LADDER {
        let descriptor = parse_sfc(fixture.source, SfcParseOptions::default())
            .expect("every ladder fixture is a well-formed SFC");
        let allocator = Allocator::new();
        let template_ast = descriptor.template.as_ref().map(|block| {
            let (root, _errors) = Parser::new(&allocator, block.content.as_ref()).parse();
            root
        });

        let presets = [
            ("full", SfcCroquisOptions::full()),
            ("for_compile", SfcCroquisOptions::for_compile()),
        ];
        for (preset_name, options) in presets {
            let bench_id = cstr!("croquis_analyze_{}_{}", preset_name, fixture.name);
            davinci_harness::bench_with_metrics(
                criterion,
                &bench_id,
                fixture.relative_path,
                || analyze_sfc_descriptor(&descriptor, template_ast.as_ref(), options),
            );
        }
    }
}

fn hoist_gate(criterion: &mut Criterion) {
    let fixture = LADDER
        .iter()
        .find(|fixture| fixture.name == "small")
        .expect("small ladder fixture");
    let descriptor = parse_sfc(fixture.source, SfcParseOptions::default())
        .expect("small.vue is a well-formed SFC");
    let allocator = Allocator::new();
    let template_ast = descriptor.template.as_ref().map(|block| {
        let (root, _errors) = Parser::new(&allocator, block.content.as_ref()).parse();
        root
    });
    // The hoist gate is `analyze_hoisting`. Off leaves `HoistTracker` empty.
    // On registers the same gate; no consumer populates the tracker, so the
    // two runs allocate the same.
    let mut off = SfcCroquisOptions::for_compile();
    off.analyzer_options.analyze_hoisting = false;
    let on = SfcCroquisOptions::for_compile();
    davinci_harness::bench_with_metrics(
        criterion,
        "croquis_hoist_gate_off_small",
        fixture.relative_path,
        || {
            analyze_sfc_descriptor(&descriptor, template_ast.as_ref(), off)
                .hoists
                .count()
        },
    );
    davinci_harness::bench_with_metrics(
        criterion,
        "croquis_hoist_gate_on_small",
        fixture.relative_path,
        || {
            analyze_sfc_descriptor(&descriptor, template_ast.as_ref(), on)
                .hoists
                .count()
        },
    );
}

criterion_group!(davinci_group, davinci, hoist_gate);
davinci_harness::main!(davinci_group);
