//! Projection metadata excludes implicit slot diagnostics from native carets.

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
