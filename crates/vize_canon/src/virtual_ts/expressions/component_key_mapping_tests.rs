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
    assert_eq!(
        map_generated_offset_to_source(mapping, generated),
        authored,
        "TS2322 on the generated property must start at authored `key`"
    );
}
