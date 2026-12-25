//! A third consumer of the same completed original Model, not writable reads.

use vize_ir_l1::{container::vue::DescriptorOptions, markup::SurfaceParseOptions};
use vize_ir_l1_to_l2::native_file::lower_selected_setup_sfc_native;
use vize_ir_l2::{
    file::{DeclarationKind, NativeL2IrModelState},
    op::InterpolationOp,
    resolution::Usage,
};
use vize_ir_l3::decision::{
    build_decisions,
    policy::TargetPolicy,
    vapor::{VaporExpression, VaporPart, VaporUnsupported, build_selected_setup_vapor_decisions},
};
use vize_shared_lib::{
    Allocator,
    config::{VueDialect, VueVersion},
    cstr,
    id::NodeId,
};

fn descriptor() -> DescriptorOptions {
    DescriptorOptions {
        version: VueVersion::V3,
        dialect: VueDialect::Vue,
        template: SurfaceParseOptions::default(),
    }
}

#[test]
fn original_models_retain_their_write_owner_and_neutral_analysis_cannot_promote_them() {
    let pack: serde_json::Value = serde_json::from_str(include_str!(
        "../../../compiler/sfc/tests/fixtures/native_original_input_model_inputs_vue_3_5_35.json"
    ))
    .expect("original input fixtures");
    let fixtures = pack["fixtures"].as_array().expect("original inputs");
    assert_eq!(fixtures.len(), 7);
    for fixture in fixtures {
        let source = fixture["source"].as_str().expect("whole source");
        let name = fixture["binding"].as_str().expect("authored target");
        let arena = Allocator::default();
        let observation = lower_selected_setup_sfc_native(&arena, source, descriptor());
        let selected = observation.admitted().expect("actual selected completion");
        let setup = selected.setup();
        let file = setup.l2ir();
        let before = file.artifact().provenance().to_vec();
        let analysis = build_selected_setup_vapor_decisions(setup).expect("original decisions");
        let facts = analysis.vapor().expect("Vapor facts");
        assert!(
            facts.unsupported().is_empty(),
            "{source}: {:?}",
            facts.unsupported()
        );
        let [root] = facts.roots() else {
            panic!("one original root");
        };
        let [
            VaporPart::Open {
                node,
                element,
                void: true,
            },
            VaporPart::Model { model },
        ] = facts.parts(root).expect("actual contiguous root")
        else {
            panic!("one original void input and canonical Model role");
        };
        assert_eq!(facts.inherit_attrs(), Some(*node));
        assert_eq!(root.node(), *node);
        let original = model.original().expect("original Model");
        assert!(original.accepts_element(*node, element));
        assert_eq!(
            original.state(),
            NativeL2IrModelState::Admitted(model.resolution().node())
        );
        let occurrence = model.occurrence().expect("original occurrence");
        let binding = model.binding().expect("actual binding");
        let declaration = binding.declaration().expect("actual declaration");
        assert_eq!(occurrence.usage, Usage::ReadWrite);
        assert_eq!(occurrence.name, name);
        assert_eq!(
            model.authored_span().expect("authored span").slice(source),
            name
        );
        assert!(matches!(
            declaration.kind,
            DeclarationKind::Let | DeclarationKind::Var
        ));
        assert_eq!(declaration.scope, setup.scope());
        assert_eq!(declaration.unit, setup.unit());
        assert!(model.resolution().accepts(binding));
        assert!(setup.binding(binding).is_ok());
        assert!(core::ptr::eq(model.resolution().l2ir(), file));
        assert!(
            analysis
                .tables()
                .nodes
                .get(*node)
                .is_some_and(|row| row.dynamic_bindings.as_slice() == [model.resolution().node()])
        );
        assert_eq!(file.artifact().provenance(), before);
        let neutral =
            build_decisions(file.artifact(), TargetPolicy::Vapor).expect("original decisions");
        let neutral = neutral.vapor().expect("neutral facts");
        assert!(
            neutral
                .unsupported()
                .iter()
                .any(|row| row.reason == VaporUnsupported::ElementSemantics)
        );
        assert!(
            neutral
                .roots()
                .iter()
                .all(|root| neutral.parts(root).is_some_and(|parts| parts
                    .iter()
                    .all(|part| !matches!(part, VaporPart::Model { .. }))))
        );
    }
}

#[test]
fn foreign_equal_roots_do_not_replace_original_model_ownership() {
    let source =
        "<script setup>let draft='x'</script><template><input v-model='draft'/></template>";
    let arena = Allocator::default();
    let first = lower_selected_setup_sfc_native(&arena, source, descriptor());
    let second = lower_selected_setup_sfc_native(&arena, source, descriptor());
    let first_view = first.admitted().expect("first setup");
    let second_view = second.admitted().expect("second setup");
    let first_setup = first_view.setup();
    let second_setup = second_view.setup();
    let first = build_selected_setup_vapor_decisions(first_setup).expect("original decisions");
    let second = build_selected_setup_vapor_decisions(second_setup).expect("original decisions");
    let first_facts = first.vapor().expect("first facts");
    let second_facts = second.vapor().expect("second facts");
    let [first_root] = first_facts.roots() else {
        panic!("first root");
    };
    let [second_root] = second_facts.roots() else {
        panic!("second root");
    };
    assert_eq!(first_root.node(), second_root.node());
    assert!(first_facts.parts(second_root).is_none());
    assert!(second_facts.parts(first_root).is_none());
    let [
        VaporPart::Open { node, element, .. },
        VaporPart::Model { model },
    ] = second_facts.parts(second_root).expect("second parts")
    else {
        panic!("second canonical parts");
    };
    let [first_original] = first.l2ir().native_models() else {
        panic!("first original");
    };
    assert!(!first_original.accepts_element(*node, element));
    assert!(!core::ptr::eq(model.resolution().l2ir(), first.l2ir()));
    assert!(
        first_setup
            .binding(model.binding().expect("second binding"))
            .is_err()
    );
}

#[test]
fn ordinary_input_keeps_its_old_nonvoid_refusal_and_lexical_reads_stay_reads() {
    for template in ["<input/>", "{{draft}}"] {
        let source = cstr!("<script setup>let draft='x'</script><template>{template}</template>");
        let arena = Allocator::default();
        let observation = lower_selected_setup_sfc_native(&arena, &source, descriptor());
        let selected = observation.admitted().expect("actual setup");
        let setup = selected.setup();
        let analysis = build_selected_setup_vapor_decisions(setup).expect("original decisions");
        let facts = analysis.vapor().expect("facts");
        let [root] = facts.roots() else {
            panic!("one root");
        };
        let parts = facts.parts(root).expect("parts");
        if template == "<input/>" {
            assert_eq!(facts.unsupported().len(), 1);
            assert_eq!(
                facts.unsupported()[0].reason,
                VaporUnsupported::ElementSemantics
            );
            assert!(matches!(
                parts,
                [VaporPart::Open { void: false, .. }, VaporPart::Close { .. }]
            ));
        } else {
            assert!(facts.unsupported().is_empty());
            let [VaporPart::Interpolation { expression, .. }] = parts else {
                panic!("original normal read");
            };
            let [read] = expression
                .resolution()
                .table()
                .expect("table")
                .occurrences()
            else {
                panic!("one read");
            };
            assert_eq!(read.usage, Usage::Read);
        }
    }
}

#[test]
fn model_role_does_not_grow_the_existing_largest_part_payload() {
    type LargestOldPayload = (
        NodeId,
        &'static InterpolationOp<'static>,
        VaporExpression<'static, 'static>,
    );
    let previous_bound = core::mem::size_of::<LargestOldPayload>() + core::mem::size_of::<usize>();
    let current = core::mem::size_of::<VaporPart<'static, 'static>>();
    eprintln!("Vapor ordered part previous_bound={previous_bound} current={current}");
    assert!(current <= previous_bound);
}
