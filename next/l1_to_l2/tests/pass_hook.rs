//! The per-pass artifact hook (`run_transform_with_pass_hook`): it sees
//! every executed pass of the artifact-selected plan, in order, with the
//! post-pass L2 tree, and it only observes - the facts, diagnostics and
//! folio equal the hook-free `run_transform` run exactly.

use vize_ir_l1_to_l2::lower;
use vize_ir_l1_to_l2::pass::{TransformProfile, run_transform, run_transform_with_pass_hook};
use vize_ir_l2::dump::Page as L2Page;
use vize_shared_lib::dump::{Dump, Mode as DumpMode};
use vize_shared_lib::pass::BudgetObserver;
use vize_shared_lib::{Allocator, String};

const SOURCE: &str = r#"<Comp v-model="x"><template #a>hi</template></Comp><p>{{ y }}</p>"#;

#[test]
fn the_hook_sees_every_executed_pass_in_order_with_the_post_pass_tree() {
    let allocator = Allocator::default();
    let (tree, errors) = vize_ir_l1::markup::parse(&allocator, SOURCE);
    let mut lowered = lower(&allocator, &tree, &errors);
    let before = L2Page::of(&lowered.artifact.root.ops).print_to_string(DumpMode::Full);

    let mut seen: Vec<(String, usize, usize, String)> = Vec::new();
    let mut budget = BudgetObserver::new();
    run_transform_with_pass_hook(
        &mut lowered,
        &mut budget,
        TransformProfile::DEFAULT,
        |event, lowered| {
            seen.push((
                String::from(event.desc().name),
                event.group_index,
                event.pass_index,
                L2Page::of(&lowered.artifact.root.ops).print_to_string(DumpMode::Full),
            ));
        },
    );

    // The plan the artifact selected: slot carriers and a model binding
    // keep both mandatory barriers, and the default profile keeps the
    // optional static and complexity analyses, which fuse into one walk -
    // four passes, three walks, in the selectable table's order.
    let names: Vec<(&str, usize, usize)> = seen
        .iter()
        .map(|(name, group, pass, _)| (name.as_str(), *group, *pass))
        .collect();
    assert_eq!(
        names,
        vec![
            ("v-slot", 0, 0),
            ("v-model", 1, 1),
            ("hoist-static", 2, 2),
            ("template-complexity", 2, 3)
        ]
    );
    assert_eq!((budget.passes, budget.walks), (4, 3));
    // Every Vue 3 pass here preserves the tree (facts go to side tables),
    // so each post-pass page is the lowering's page byte for byte.
    for (_, _, _, page) in &seen {
        assert_eq!(page, &before);
    }
}

#[test]
fn the_hook_only_observes() {
    let allocator = Allocator::default();
    let (tree, errors) = vize_ir_l1::markup::parse(&allocator, SOURCE);
    let mut hooked = lower(&allocator, &tree, &errors);
    let mut plain = lower(&allocator, &tree, &errors);

    let mut hooked_budget = BudgetObserver::new();
    let hooked_facts = run_transform_with_pass_hook(
        &mut hooked,
        &mut hooked_budget,
        TransformProfile::DEFAULT,
        |_, _| {},
    );
    let mut plain_budget = BudgetObserver::new();
    let plain_facts = run_transform(&mut plain, &mut plain_budget);

    assert_eq!(hooked_budget, plain_budget);
    assert_eq!(hooked.diagnostics, plain.diagnostics);
    assert_eq!(hooked.artifact.provenance, plain.artifact.provenance);
    assert_eq!(
        L2Page::of(&hooked.artifact.root.ops).print_to_string(DumpMode::Full),
        L2Page::of(&plain.artifact.root.ops).print_to_string(DumpMode::Full)
    );
    assert_eq!(hooked_facts.slot_facts, plain_facts.slot_facts);
    assert_eq!(hooked_facts.model_faults, plain_facts.model_faults);
    assert_eq!(hooked_facts.static_facts, plain_facts.static_facts);
    assert_eq!(hooked.artifact.if_facts, plain.artifact.if_facts);
    assert_eq!(hooked.artifact.for_facts, plain.artifact.for_facts);
    assert_eq!(hooked.artifact.texts, plain.artifact.texts);
}
