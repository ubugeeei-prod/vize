//! Real static type ownership reaches all three existing mutable Model consumers.

use vize_ir_l1::{container::vue::DescriptorOptions, markup::SurfaceParseOptions};
use vize_ir_l1_to_l2::native_file::lower_selected_setup_sfc_native;
use vize_ir_l2::{
    file::{DeclarationKind, InitializerKind, NativeL2IrModelKind, NativeL2IrModelState},
    op::{BindingOp, Op},
    resolution::Usage,
};
use vize_ir_l3::decision::{
    ssr::build_selected_setup_ssr_decisions,
    template::build_selected_setup_dom_decisions,
    vapor::{VaporPart, build_selected_setup_vapor_decisions},
};
use vize_shared_lib::{
    Allocator,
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
fn original_checkbox_type_and_real_mutable_binding_reach_all_three_consumers() {
    let pack: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../compiler/sfc/tests/fixtures/native_original_input_model_checkbox_inputs.json"
    ))
    .expect("original input fixtures");
    let fixtures = pack["fixtures"]
        .as_array()
        .expect("three new physical originals");
    assert_eq!(fixtures.len(), 3);
    let first = fixtures.first().expect("exact inline successor");
    assert_eq!(
        first["source"],
        "<script setup>let draft=''</script><template><input v-model='draft' type='checkbox'/></template>"
    );
    assert_eq!(
        first["successorOf"]["historicalCompleteNativePacket"],
        false
    );
    for fixture in fixtures {
        let source = fixture["source"].as_str().expect("source");
        let name = fixture["binding"].as_str().expect("binding");
        let arena = Allocator::default();
        let observation = lower_selected_setup_sfc_native(&arena, source, descriptor());
        let view = observation
            .admitted()
            .expect("normally closed original File");
        let setup = view.setup();
        let file = setup.l2ir();
        let before = file.artifact().provenance().to_vec();
        let [original] = file.native_models() else {
            panic!("one original Model");
        };
        let NativeL2IrModelState::Admitted(node) = original.state() else {
            panic!("closed Model");
        };
        assert_eq!(original.kind(), Some(NativeL2IrModelKind::Checkbox));
        let element_node = original.element_node().expect("Element");
        let [Op::Element(element)] = file.artifact().root().ops.as_slice() else {
            panic!("root input");
        };
        let [BindingOp::Model(model)] = element.bindings.as_slice() else {
            panic!("actual Model");
        };
        assert!(model.argument.is_none() && model.attributes.is_empty());
        let [attribute] = element.attributes.as_slice() else {
            panic!("one original type");
        };
        let value = file
            .native_attribute_value_for(0, element, 0)
            .expect("closed static type owner");
        let original_value = value.observation().expect("original source");
        assert_eq!(attribute.name, "type");
        assert_eq!(attribute.value, Some("checkbox"));
        assert_eq!(original_value.name_span().slice(source), "type");
        assert_eq!(original_value.source().span().slice(source), "checkbox");
        assert!(original_value.source().decode_map().is_none());
        assert!(core::ptr::eq(
            original_value.source().authored_root(),
            source
        ));
        assert!(core::ptr::eq(
            value.attribute().expect("actual slot"),
            attribute
        ));
        let dom = build_selected_setup_dom_decisions(setup).expect("original decisions");
        let dom_facts = dom.dom().expect("DOM facts");
        assert!(
            dom_facts.unsupported().is_empty(),
            "{:?}",
            dom_facts.unsupported()
        );
        let dom_model = dom_facts.file_model(node).expect("DOM Model");
        let ssr = build_selected_setup_ssr_decisions(setup).expect("original decisions");
        assert!(ssr.ssr().expect("SSR facts").unsupported().is_empty());
        let ssr_model = ssr
            .model(element_node, element)
            .expect("original decisions")
            .expect("SSR Model");
        assert!(
            ssr.expression(node)
                .expect("dedicated Model value")
                .reads()
                .is_empty()
        );
        let vapor = build_selected_setup_vapor_decisions(setup).expect("original decisions");
        let facts = vapor.vapor().expect("Vapor facts");
        assert!(facts.unsupported().is_empty(), "{:?}", facts.unsupported());
        let [root] = facts.roots() else {
            panic!("one root");
        };
        let [
            VaporPart::Open { void: true, .. },
            VaporPart::Model { model: vapor_model },
        ] = facts.parts(root).expect("Vapor parts")
        else {
            panic!("genuine void Model");
        };
        for (resolution, binding, occurrence) in [
            (
                dom_model.resolution(),
                dom_model.binding(),
                dom_model.occurrence(),
            ),
            (
                ssr_model.resolution(),
                ssr_model.binding(),
                ssr_model.occurrence(),
            ),
            (
                vapor_model.resolution(),
                vapor_model.binding().expect("binding"),
                vapor_model.occurrence().expect("occurrence"),
            ),
        ] {
            assert!(core::ptr::eq(resolution.l2ir(), file));
            assert_eq!(resolution.node(), node);
            assert_eq!(resolution.scope(), Some(setup.scope()));
            assert!(resolution.accepts(binding) && setup.binding(binding).is_ok());
            assert_eq!(occurrence.usage, Usage::ReadWrite);
            assert_eq!(occurrence.name, name);
            assert_eq!(original.binding(), Some(binding.id()));
            let declaration = binding.declaration().expect("actual declaration");
            assert!(declaration.is_direct_program());
            assert!(matches!(
                declaration.kind,
                DeclarationKind::Let | DeclarationKind::Var
            ));
            assert_eq!(declaration.initializer, InitializerKind::PrimitiveLiteral);
            assert_eq!(declaration.unit, setup.unit());
            assert_eq!(declaration.scope, setup.scope());
        }
        assert!(core::ptr::eq(dom_model.original(), original));
        assert!(core::ptr::eq(ssr_model.original(), original));
        assert!(core::ptr::eq(
            vapor_model.original().expect("Vapor owner"),
            original
        ));
        assert_eq!(file.artifact().provenance(), before);
    }
}

#[test]
fn all_derived_checkbox_outside_inputs_remain_lower_refusals() {
    let pack: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../compiler/sfc/tests/fixtures/native_original_input_model_checkbox_refusal_inputs.json"
    )).expect("original input fixtures");
    let cases = pack["cases"].as_array().expect("derived outside inputs");
    assert_eq!(cases.len(), 16);
    for case in cases {
        let source = case["source"].as_str().expect("source");
        let arena = Allocator::default();
        let observation = lower_selected_setup_sfc_native(&arena, source, descriptor());
        assert!(observation.admitted().is_none(), "{source}");
        let file = observation
            .original()
            .template()
            .and_then(|template| template.file());
        assert!(file.is_none_or(|file| !file.is_complete()));
        if let Some(file) = file {
            for original in file.native_models() {
                assert_eq!(original.kind(), None);
            }
        }
    }
}
