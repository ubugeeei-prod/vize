//! Reserved component keys keep the authored attribute-name location.

use super::super::{
    generate_virtual_ts,
    mapping::{map_generated_offset_to_source, mapping_for_generated_offset},
};
use vize_croquis::{Analyzer, AnalyzerOptions};

#[test]
fn component_key_property_name_maps_to_the_authored_key() {
    let script = "import Child from './Child.vue'; const key: bigint = 1n";
    let template = r#"<Child :key="key" />"#;
    let allocator = vize_carton::Allocator::new();
    let (root, _) = vize_armature::parse(&allocator, template);
    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    analyzer.analyze_script_setup(script);
    analyzer.analyze_template(&root);
    let output = generate_virtual_ts(&analyzer.finish(), Some(script), Some(&root), 0);
    let generated = output.code.find("{ key: (key)").unwrap() + 2;
    let authored = template.find("key=").unwrap();
    let mapping = mapping_for_generated_offset(output.mapping.spans(), generated).unwrap();
    let anchor = mapping
        .sub_spans
        .iter()
        .find(|span| span.gen_range.start == generated)
        .unwrap();
    assert_eq!(output.code.get(anchor.gen_range.clone()), Some("key:"));
    assert_eq!(anchor.src_range.len(), 3);
    assert!(!output.code.contains("optional VNode discrimination"));
    assert_eq!(
        map_generated_offset_to_source(mapping, generated),
        authored,
        "TS2322 on the generated property must start at authored `key`"
    );
}

#[test]
fn dynamic_key_vnode_import_avoids_an_authored_type_name() {
    let script = "type __vize$KeyVNode = number; const target = null as unknown as import('vue').VNode; const key: bigint = 1n";
    let allocator = vize_carton::Allocator::new();
    let (root, _) = vize_armature::parse(&allocator, r#"<component :is="target" :key="key" />"#);
    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    analyzer.analyze_script_setup(script);
    analyzer.analyze_template(&root);
    let output = generate_virtual_ts(&analyzer.finish(), Some(script), Some(&root), 0);
    assert!(
        output
            .code
            .contains("import type { VNode as __vize$KeyVNode_1 } from 'vue';")
    );
    assert!(
        output
            .code
            .contains("unknown extends __vize$KeyVNode_1 ? never : __vize$KeyVNode_1")
    );
}
