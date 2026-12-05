//! A static name check has its own owner beside the navigable slot lookup.

use std::path::Path;

use super::{ContentMapperSpanKind, generate_vue_content_mapper_transform};
use crate::batch::ContentMapperSpan;

const SOURCE: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/Unknown.vue.txt"
));

#[test]
fn implicit_name_owner_is_diagnostic_only_before_native_caret_rows_are_split() {
    use crate::virtual_ts::{
        ProjectionFeatures, VirtualTsGenerationOptions, VirtualTsOptions,
        generate_virtual_ts_with_offsets_and_checks,
    };
    use vize_croquis::{Analyzer, AnalyzerOptions};

    let script = "defineSlots<{ header(): unknown }>()";
    let allocator = vize_carton::Allocator::new();
    let (root, _) = vize_armature::parse(&allocator, "<slot />");
    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    analyzer.analyze_script_setup(script);
    analyzer.analyze_template(&root);
    let output = generate_virtual_ts_with_offsets_and_checks(
        &analyzer.finish(),
        Some(script),
        Some(&root),
        0,
        100,
        &VirtualTsOptions::default(),
        VirtualTsGenerationOptions::default(),
    );
    let marker = "[/*__vizeSlotNameCheck__*/";
    let argument = output.code.find(marker).expect("implicit name check") + marker.len();
    let owners: Vec<_> = output
        .mapping
        .rows()
        .filter(|row| row.span.gen_range.start == argument)
        .map(|row| {
            (
                row.span.gen_range.clone(),
                row.span.src_range.clone(),
                row.meta.features,
            )
        })
        .collect();
    assert_eq!(
        owners,
        [(
            argument..argument + "\"default\"".len(),
            101..105,
            ProjectionFeatures::DIAGNOSTICS
        )]
    );
}

#[test]
fn static_slot_name_check_has_a_diagnostic_only_owner_at_its_argument() {
    let result = generate_vue_content_mapper_transform(Path::new("Unknown.vue"), SOURCE)
        .expect("slot outlet transform");
    let marker = "[/*__vizeSlotNameCheck__*/";
    let access = result.text.find(marker).expect("checked slot access") + marker.len();
    let name = SOURCE.find("name=\"nope\"").expect("authored name") + "name=\"".len();
    let owners: Vec<_> = result
        .mappings
        .iter()
        .filter(|span| (span.0[0]..span.0[0] + span.0[1]).contains(&access))
        .copied()
        .collect();
    assert_eq!(
        owners,
        [ContentMapperSpan([
            access,
            "\"nope\"".len(),
            name,
            "nope".len(),
            ContentMapperSpanKind::Atom as usize,
            0,
        ])]
    );
    let lookup = result
        .text
        .find("__vizeSlotOutlet((undefined as unknown as $Slots & Record<string, unknown>)[\"nope\"])")
        .expect("original slot navigation");
    let lookup_name = lookup + result.text.get(lookup..).unwrap().find("nope").unwrap();
    let navigation: Vec<_> = result
        .mappings
        .iter()
        .filter(|span| span.0[0] == lookup_name)
        .copied()
        .collect();
    assert_eq!(
        navigation,
        [ContentMapperSpan([
            lookup_name,
            4,
            name,
            4,
            ContentMapperSpanKind::Verbatim as usize,
            super::span_features::CONTENT_MAPPER_SPAN_FEATURES_ALL
        ])]
    );
    let ignored = result
        .diagnostic_directives
        .iter()
        .flat_map(|table| &table.directives)
        .filter(|directive| {
            let [_, _, start, end, policy, _] = directive.0;
            policy == 0 && (start..end).contains(&access)
        })
        .count();
    assert_eq!(
        ignored, 0,
        "unknown slot diagnostics must not be scaffold ignores"
    );
}
