//! Actual original modifier custody reaches all three existing Model consumers.

mod native_model_checkbox;
mod native_model_number;

use vize_ir_l1::{container::vue::DescriptorOptions, markup::SurfaceParseOptions};
use vize_ir_l1_to_l2::native_file::lower_selected_setup_sfc_native;
use vize_ir_l2::{
    file::{DeclarationKind, NativeL2IrModelState},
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
    cstr,
};

fn descriptor() -> DescriptorOptions {
    DescriptorOptions {
        version: VueVersion::V3,
        dialect: VueDialect::Vue,
        template: SurfaceParseOptions::default(),
    }
}

#[test]
fn original_lazy_tokens_and_write_bindings_are_shared_without_generic_read_promotion() {
    let pack: serde_json::Value = serde_json::from_str(include_str!(
        "../../../compiler/sfc/tests/fixtures/native_original_input_model_modifier_inputs.json"
    ))
    .expect("original input fixtures");
    let groups = pack["groups"].as_array().expect("groups");
    let lazy_ids = groups
        .iter()
        .find(|group| group["modifier"] == "lazy")
        .and_then(|group| group["ids"].as_array())
        .expect("lazy group");
    let mut fixtures: Vec<serde_json::Value> = pack["fixtures"]
        .as_array()
        .expect("new input fixtures")
        .iter()
        .filter(|fixture| lazy_ids.contains(&fixture["id"]))
        .cloned()
        .collect();
    assert_eq!(fixtures.len(), 3);
    // This exact previous inline refusal is intentionally supported too.
    fixtures.push(serde_json::json!({
        "id": "previous-inline-empty-initializer",
        "source": "<script setup>let draft=''</script><template><input v-model.lazy='draft'/></template>",
        "binding": "draft"
    }));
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
            panic!("one original model");
        };
        let NativeL2IrModelState::Admitted(node) = original.state() else {
            panic!("closed model");
        };
        let element_node = original.element_node().expect("original element");
        let [Op::Element(element)] = file.artifact().root().ops.as_slice() else {
            panic!("root input");
        };
        let [BindingOp::Model(model)] = element.bindings.as_slice() else {
            panic!("one original contract");
        };
        let [modifier] = model.attributes.as_slice() else {
            panic!("one authored lazy");
        };
        assert_eq!(modifier.name, "lazy");
        assert_eq!(modifier.value, None);
        assert_eq!(Some(modifier.span), original.input().operand().lazy_span());
        assert_eq!(original.input().operand().trim_span(), None);
        assert!(core::ptr::eq(modifier.name, modifier.span.slice(source)));

        let dom = build_selected_setup_dom_decisions(setup).expect("original decisions");
        let dom_facts = dom.dom().expect("DOM facts");
        assert!(
            dom_facts.unsupported().is_empty(),
            "{:?}",
            dom_facts.unsupported()
        );
        let dom_model = dom_facts.file_model(node).expect("DOM model");
        let ssr = build_selected_setup_ssr_decisions(setup).expect("original decisions");
        assert!(ssr.ssr().expect("SSR facts").unsupported().is_empty());
        let ssr_model = ssr
            .model(element_node, element)
            .expect("original decisions")
            .expect("SSR model");
        assert!(
            ssr.expression(node)
                .expect("SSR model expression")
                .reads()
                .is_empty()
        );
        let vapor = build_selected_setup_vapor_decisions(setup).expect("original decisions");
        let vapor_facts = vapor.vapor().expect("Vapor facts");
        assert!(vapor_facts.unsupported().is_empty());
        let [root] = vapor_facts.roots() else {
            panic!("one Vapor root");
        };
        let [
            VaporPart::Open { void: true, .. },
            VaporPart::Model { model: vapor_model },
        ] = vapor_facts.parts(root).expect("Vapor parts")
        else {
            panic!("genuine open/model");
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
                vapor_model.binding().expect("Vapor binding"),
                vapor_model.occurrence().expect("Vapor occurrence"),
            ),
        ] {
            assert!(core::ptr::eq(resolution.l2ir(), file));
            assert_eq!(resolution.node(), node);
            assert_eq!(resolution.scope(), Some(setup.scope()));
            assert!(resolution.accepts(binding) && setup.binding(binding).is_ok());
            assert_eq!(occurrence.usage, Usage::ReadWrite);
            assert_eq!(occurrence.name, name);
            assert_eq!(original.binding(), Some(binding.id()));
            let declaration = binding.declaration().expect("actual direct declaration");
            assert!(matches!(
                declaration.kind,
                DeclarationKind::Let | DeclarationKind::Var
            ));
            assert_eq!(declaration.unit, setup.unit());
            assert_eq!(declaration.scope, setup.scope());
        }
        assert!(core::ptr::eq(dom_model.original(), original));
        assert!(core::ptr::eq(ssr_model.original(), original));
        assert!(core::ptr::eq(
            vapor_model.original().expect("Vapor original"),
            original
        ));
        assert_eq!(file.artifact().provenance(), before);
    }
}

#[test]
fn other_model_modifiers_and_arguments_remain_lower_refusals() {
    for head in [
        // Exact former single-number input is the new number fixture's first row.
        "v-model.number.number",
        "v-model.number.lazy",
        "v-model.lazy.lazy",
        "v-model.lazy.number",
        "v-model.lazy.trim",
        "v-model.trim.trim",
        "v-model.trim.lazy",
        "v-model:arg.trim",
        "v-model:arg.lazy",
    ] {
        let source = cstr!(
            "<script setup>let draft=''</script><template><input {head}='draft'/></template>"
        );
        let arena = Allocator::default();
        let observation = lower_selected_setup_sfc_native(&arena, &source, descriptor());
        assert!(observation.admitted().is_none(), "{source}");
        let file = observation
            .original()
            .template()
            .and_then(|template| template.file());
        assert!(file.is_none_or(|file| !file.is_complete()));
    }
}
