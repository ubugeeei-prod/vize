use vize_ir_l1::{container::vue::DescriptorOptions, markup::SurfaceParseOptions};
use vize_ir_l1_to_l2::native_file::lower_selected_setup_sfc_native;
use vize_ir_l2::{
    file::{DeclarationKind, L2IrResolution, NativeL2IrModelState},
    resolution::Usage,
};
use vize_ir_l3::decision::ssr::{
    SsrPart, SsrSetupExpression, SsrSetupRead, build_selected_setup_ssr_decisions,
};
use vize_shared_lib::{
    Allocator, String,
    config::{VueDialect, VueVersion},
};

fn descriptor() -> DescriptorOptions {
    DescriptorOptions {
        version: VueVersion::V3,
        dialect: VueDialect::Vue,
        template: SurfaceParseOptions::default(),
    }
}

#[test]
fn seven_original_models_retain_write_identity_without_becoming_generic_reads() {
    let pack: serde_json::Value = serde_json::from_str(include_str!(
        "../../../compiler/sfc/tests/fixtures/native_original_input_model_inputs_vue_3_5_35.json"
    ))
    .expect("original input fixtures");
    let fixtures = pack["fixtures"].as_array().expect("original fixtures");
    assert_eq!(fixtures.len(), 7);
    for fixture in fixtures {
        let source = fixture["source"].as_str().expect("whole original source");
        let name = fixture["binding"].as_str().expect("authored binding");
        let arena = Allocator::default();
        let observation = lower_selected_setup_sfc_native(&arena, source, descriptor());
        let admitted = observation.admitted().expect("genuine setup completion");
        let setup = admitted.setup();
        let file = setup.l2ir();
        let provenance = file.artifact().provenance().to_vec();
        let analysis = build_selected_setup_ssr_decisions(setup).expect("original decisions");
        let facts = analysis.ssr().expect("SSR decisions");
        assert!(
            facts.unsupported().is_empty(),
            "{source}: {:?}",
            facts.unsupported()
        );
        let [
            SsrPart::Open {
                node: root,
                element,
                void: true,
            },
        ] = facts.parts()
        else {
            panic!("{source}: sole actual void opening");
        };
        let [original] = file.native_models() else {
            panic!("one actual Model");
        };
        let NativeL2IrModelState::Admitted(node) = original.state() else {
            panic!("normally closed Model");
        };
        let expression = analysis
            .expression(node)
            .expect("canonical Model value role");
        assert!(
            expression.reads().is_empty(),
            "ReadWrite never becomes a normal SSR read"
        );
        let row = analysis
            .model(*root, element)
            .expect("original decisions")
            .expect("separate Model receipt");
        assert!(core::ptr::eq(row.original(), original));
        assert!(row.original().accepts(row.model()));
        assert!(row.original().accepts_element(*root, element));
        assert!(core::ptr::eq(row.resolution().l2ir(), file));
        assert_eq!(row.resolution().node(), node);
        assert_eq!(row.resolution().scope(), Some(setup.scope()));
        assert_eq!(row.occurrence().usage, Usage::ReadWrite);
        assert_eq!(row.occurrence().name, name);
        assert_eq!(row.authored_span().slice(source), name);
        assert!(row.resolution().accepts(row.binding()));
        assert!(setup.binding(row.binding()).is_ok());
        let declaration = row.binding().declaration().expect("actual declaration");
        assert!(matches!(
            declaration.kind,
            DeclarationKind::Let | DeclarationKind::Var
        ));
        assert_eq!(declaration.unit, setup.unit());
        assert_eq!(declaration.scope, setup.scope());
        let [occurrence] = expression
            .resolution()
            .table()
            .expect("actual table")
            .occurrences()
        else {
            panic!("one original semantic occurrence");
        };
        assert!(core::ptr::eq(row.occurrence(), occurrence));
        assert_eq!(file.artifact().provenance(), provenance);
    }
}

#[test]
fn equal_foreign_ids_and_source_bytes_cannot_supply_an_opening_owner() {
    let source_a = String::from(
        "<script setup>let draft='x'</script><template><input v-model='draft'/></template>",
    );
    let source_b = source_a.clone();
    let arena_a = Allocator::default();
    let arena_b = Allocator::default();
    let observation_a = lower_selected_setup_sfc_native(&arena_a, &source_a, descriptor());
    let observation_b = lower_selected_setup_sfc_native(&arena_b, &source_b, descriptor());
    let admitted_a = observation_a.admitted().expect("first setup");
    let admitted_b = observation_b.admitted().expect("second setup");
    let analysis_a =
        build_selected_setup_ssr_decisions(admitted_a.setup()).expect("original decisions");
    let analysis_b =
        build_selected_setup_ssr_decisions(admitted_b.setup()).expect("original decisions");
    let [
        SsrPart::Open {
            node: a,
            element: element_a,
            ..
        },
    ] = analysis_a.ssr().expect("first SSR").parts()
    else {
        panic!("first opening");
    };
    let [
        SsrPart::Open {
            node: b,
            element: element_b,
            ..
        },
    ] = analysis_b.ssr().expect("second SSR").parts()
    else {
        panic!("second opening");
    };
    assert_eq!(a, b);
    assert_eq!(source_a, source_b);
    assert!(!core::ptr::eq(*element_a, *element_b));
    assert!(analysis_a.model(*a, element_b).is_err());
    assert!(analysis_b.model(*b, element_a).is_err());
    assert!(
        analysis_a
            .model(*a, element_a)
            .expect("original decisions")
            .is_some()
    );
    assert!(
        analysis_b
            .model(*b, element_b)
            .expect("original decisions")
            .is_some()
    );
}

#[test]
fn ordinary_read_receipts_and_model_absence_keep_their_existing_policy() {
    let source = "<script setup>let draft='x'</script><template><p>{{draft}}</p></template>";
    let arena = Allocator::default();
    let observation = lower_selected_setup_sfc_native(&arena, source, descriptor());
    let admitted = observation.admitted().expect("actual setup");
    let analysis =
        build_selected_setup_ssr_decisions(admitted.setup()).expect("original decisions");
    let facts = analysis.ssr().expect("SSR decisions");
    assert!(facts.unsupported().is_empty());
    let [
        SsrPart::Open { node, element, .. },
        SsrPart::Interpolation { node: read, .. },
        SsrPart::Close { .. },
    ] = facts.parts()
    else {
        panic!("original direct-child shape");
    };
    assert!(
        analysis
            .model(*node, element)
            .expect("original decisions")
            .is_none()
    );
    let [occurrence] = analysis
        .expression(*read)
        .expect("normal interpolation")
        .reads()
    else {
        panic!("one normal read");
    };
    assert_eq!(occurrence.occurrence().usage, Usage::Read);
}

#[test]
fn internal_access_tag_has_a_bounded_explicit_layout_cost() {
    type LegacyCarrier = (
        L2IrResolution<'static, 'static>,
        Option<SsrSetupRead<'static, 'static>>,
    );
    let before = core::mem::size_of::<LegacyCarrier>();
    let current = core::mem::size_of::<SsrSetupExpression<'static, 'static>>();
    eprintln!("SSR expression carrier before={before} current={current}");
    assert!(current <= before + core::mem::size_of::<usize>());
    assert_eq!(
        core::mem::align_of::<LegacyCarrier>(),
        core::mem::align_of::<SsrSetupExpression<'static, 'static>>()
    );
}
