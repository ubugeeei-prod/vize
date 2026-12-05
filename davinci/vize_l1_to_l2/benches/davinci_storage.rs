//! Allocation regression probes for L1-to-L2 lowering and L2 DOM emit.
//!
//! Setup stays outside each measured stage. The `v-for` case therefore
//! accounts lowering's textual split and alias collection, while the DOM emit
//! cases account only L2 DOM emission, including modifier classification and
//! the P2-11 late-surface matrix, and the P4-9a probe accounts only the
//! template-complexity analysis over an already-lowered component. Exact
//! `allocs` budgets make the probes
//! deterministic and machine-independent. Exact peak-byte budgets are
//! platform-specific; wall time remains report-only until the reference runner
//! records it.

#![expect(clippy::expect_used, reason = "tests assert by panicking")]

use criterion::{Criterion, criterion_group};
use davinci_harness::stage::bench_stage_with_metrics;
use vize_l0::pass::NoObserver;
use vize_l0::{Allocator, cstr};
use vize_l1::markup::parse;
use vize_l1_to_l2::lower;
use vize_l4::targets::dom::artifact::emit_dom;

const VFOR_THREE_ALIASES: &str = r#"<li v-for="(item, key, index) in items">{{ item }}</li>"#;
// v-on-storage-synthetic:start
const VON_TWO_PER_BUCKET: &str =
    r#"<button @keyup.capture.once.stop.prevent.enter.escape="handler"></button>"#;
// v-on-storage-synthetic:end
const P2_11_DOM_SURFACE: &str = r#"
<div :foo-bar.camel="camelValue" v-bind.prop="nativeBag" v-on.once.capture="nativeHandlers">
  <component :is="view" v-model:[field].trim="draft[field]" @update:modelValue="sync">
    <template #header="{ row }" v-if="showHeader">
      <slot :name="row.slot" :item="row" @[row.event].once="row.handler">
        fallback {{ row.label }}
      </slot>
    </template>
    <template v-for="item in items" #default>
      <input v-model.trim="item.value" :key="item.id" v-show="item.visible">
      <span v-text="item.label"></span>
      <div v-html="item.html"></div>
      <p v-cloak>{{ item.note }}</p>
    </template>
  </component>
</div>
"#;
const HELPER_RICH_LARGE: &str = include_str!("fixtures/helper-rich-large.vue");

/// The P4-9a demo component (`tests/fixtures/complexity/dashboard.vue`):
/// every rule but `unknown`, three nesting levels, fourteen rows.
const COMPLEXITY_DASHBOARD: &str = include_str!("../tests/fixtures/complexity/dashboard.vue");

fn davinci_storage(criterion: &mut Criterion) {
    // Private investigation only. This completes and drops before every original
    // stage window; the measured fixture, closure and assertions stay unchanged.
    {
        let allocator = Allocator::new();
        let (tree, errors) = parse(&allocator, VON_TWO_PER_BUCKET);
        let mut lowered = lower(&allocator, &tree, &errors);
        let facts = vize_l1_to_l2::pass::run_transform(&mut lowered, &mut NoObserver);
        let emitted = emit_dom(&lowered, &facts).expect("original v-on fixture must emit");
        eprintln!(
            "VON_OUTPUT preamble_len={} preamble_capacity={} code_len={} code_capacity={} preamble={:?} code={:?}",
            emitted.preamble.len(),
            emitted.preamble.capacity(),
            emitted.code.len(),
            emitted.code.capacity(),
            emitted.preamble,
            emitted.code,
        );
    }
    let vfor_id = cstr!("s1_to_s2_lower_vfor_three_aliases");
    bench_stage_with_metrics(
        criterion,
        &vfor_id,
        "synthetic:v-for-three-aliases",
        |window| {
            let allocator = Allocator::new();
            let (tree, errors) = parse(&allocator, VFOR_THREE_ALIASES);
            window.measure(|| {
                let lowered = lower(&allocator, &tree, &errors);
                (
                    lowered.op_count,
                    lowered.diagnostics.len(),
                    lowered.artifact.scopes.len(),
                )
            })
        },
    );

    let von_id = cstr!("s1_to_s2_emit_von_two_per_bucket");
    bench_stage_with_metrics(
        criterion,
        &von_id,
        "synthetic:v-on-two-option-event-key-modifiers",
        |window| {
            let allocator = Allocator::new();
            let (tree, errors) = parse(&allocator, VON_TWO_PER_BUCKET);
            let mut lowered = lower(&allocator, &tree, &errors);
            let facts = vize_l1_to_l2::pass::run_transform(&mut lowered, &mut NoObserver);
            window.measure(|| {
                let emitted = emit_dom(&lowered, &facts).expect("fixture must emit");
                (emitted.preamble.len(), emitted.code.len())
            })
        },
    );

    let p2_11_id = cstr!("s1_to_s2_emit_p2_11_dom_surface");
    bench_stage_with_metrics(
        criterion,
        &p2_11_id,
        "synthetic:p2-11-dom-surface",
        |window| {
            let allocator = Allocator::new();
            let (tree, errors) = parse(&allocator, P2_11_DOM_SURFACE);
            let mut lowered = lower(&allocator, &tree, &errors);
            let facts = vize_l1_to_l2::pass::run_transform(&mut lowered, &mut NoObserver);
            window.measure(|| {
                let emitted = emit_dom(&lowered, &facts).expect("fixture must emit");
                (emitted.preamble.len(), emitted.code.len())
            })
        },
    );

    let helper_rich_allocator = Allocator::new();
    let (helper_rich_tree, helper_rich_errors) = parse(&helper_rich_allocator, HELPER_RICH_LARGE);
    let mut helper_rich_lowered = lower(
        &helper_rich_allocator,
        &helper_rich_tree,
        &helper_rich_errors,
    );
    let helper_rich_facts =
        vize_l1_to_l2::pass::run_transform(&mut helper_rich_lowered, &mut NoObserver);
    let helper_rich_probe =
        emit_dom(&helper_rich_lowered, &helper_rich_facts).expect("fixture must emit");
    assert!(
        helper_rich_probe.preamble.matches(": _").count() > 8,
        "fixture must exercise the shared helper scan"
    );
    assert!(
        helper_rich_probe.code.len() > 65_536,
        "fixture must remain a large generated module"
    );
    let helper_rich_id = cstr!("s1_to_s2_emit_helper_rich_large");
    bench_stage_with_metrics(
        criterion,
        &helper_rich_id,
        "fixture:davinci/vize_l1_to_l2/benches/fixtures/helper-rich-large.vue",
        |window| {
            window.measure(|| {
                let emitted =
                    emit_dom(&helper_rich_lowered, &helper_rich_facts).expect("fixture must emit");
                (emitted.preamble.len(), emitted.code.len())
            })
        },
    );
}

fn davinci_complexity(criterion: &mut Criterion) {
    let complexity_id = cstr!("s1_to_s2_pass_template_complexity");
    bench_stage_with_metrics(
        criterion,
        &complexity_id,
        "fixture:complexity/dashboard.vue",
        |window| {
            let allocator = Allocator::new();
            let (tree, errors) = parse(&allocator, COMPLEXITY_DASHBOARD);
            let lowered = lower(&allocator, &tree, &errors);
            window.measure(|| {
                let facts = vize_l1_to_l2::pass::cfg::run(&lowered);
                (facts.cyclomatic, facts.contributions.len())
            })
        },
    );
}

criterion_group!(davinci_storage_group, davinci_storage, davinci_complexity);
davinci_harness::main!(davinci_storage_group);
