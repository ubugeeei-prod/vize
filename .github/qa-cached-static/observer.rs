//! Temporary source-paired observer; never part of the product correction.
use std::hint::black_box;
use std::time::Instant;

use davinci_harness::instruction;
use vize_atelier_core::codegen::{
    CodegenResultWithSections,
    generate_with_sections_and_experimental_options_slot_scope_and_environment as generate,
};
use vize_atelier_core::options::{
    BindingMetadata, BindingType, CodegenExperimentalOptions, CodegenMode, CodegenOptions,
    CustomElementMatcher, TemplateSyntaxMode,
};
use vize_atelier_dom::{
    DomCompilerOptions,
    compile_template_with_custom_elements_and_template_syntax_and_hoisted_scope_id_with_sections_and_codegen_options as compile,
};
use vize_l0::{Allocator, FxHashMap, String};

#[global_allocator]
static ALLOCATOR: davinci_harness::alloc::CountingAllocator =
    davinci_harness::alloc::CountingAllocator::mimalloc();

fn bindings() -> BindingMetadata {
    BindingMetadata {
        bindings: [
            ("msg", BindingType::SetupRef),
            ("ok", BindingType::SetupMaybeRef),
            ("handler", BindingType::SetupConst),
            ("list", BindingType::SetupReactiveConst),
            ("cls", BindingType::SetupLet),
            ("items", BindingType::Props),
            ("Foo", BindingType::SetupConst),
        ]
        .into_iter()
        .map(|(name, kind)| (name.into(), kind))
        .collect(),
        props_aliases: FxHashMap::default(),
        is_script_setup: true,
    }
}

fn normalize(result: &CodegenResultWithSections) -> serde_json::Value {
    serde_json::json!({
        "code": result.result.code.as_str(),
        "preamble": result.result.preamble.as_str(),
        "map": result.result.map.as_ref().map(|value| value.as_str()),
        "sections": result.sections.as_ref().map(|value| [
            value.imports_len, value.assets_start, value.assets_end,
            value.return_expr_start, value.return_expr_end,
        ]),
        "diagnostics": [],
    })
}

fn main() {
    davinci_harness::alloc::mark_installed();
    let args: Vec<_> = std::env::args().collect();
    assert_eq!(args.len(), 5, "depth siblings map iterations");
    let depth = args[1].parse::<usize>().expect("depth");
    let siblings = args[2].parse::<usize>().expect("siblings");
    let map = args[3].parse::<bool>().expect("map");
    let iterations = args[4].parse::<usize>().expect("iterations");
    assert!([8, 64, 512].contains(&depth));
    assert!([1, 2].contains(&siblings));
    assert!(iterations > 0);
    let mut source = String::from("<div>");
    for _ in 0..siblings {
        for _ in 0..depth {
            source.push_str("<span>");
        }
        source.push_str("leaf");
        for _ in 0..depth {
            source.push_str("</span>");
        }
    }
    if siblings == 1 {
        source.push_str("{{ msg }}");
    }
    source.push_str("</div>");
    let arena = Allocator::new();
    let options = CodegenOptions {
        mode: CodegenMode::Module,
        inline: true,
        prefix_identifiers: true,
        source_map: map,
        filename: "Recorded.vue".into(),
        binding_metadata: Some(bindings()),
        ..Default::default()
    };
    // The no-map native entry can return an untransformed compatibility AST.
    // Prepare the transformed AST through the map-requested entry outside every
    // emitter window, then retain the original requested-map public control.
    let preparation_options = DomCompilerOptions {
        mode: CodegenMode::Module,
        inline: true,
        prefix_identifiers: true,
        source_map: true,
        binding_metadata: Some(bindings()),
        ..Default::default()
    };
    let (root, diagnostics, prepared_public) = compile(
        &arena,
        &source,
        preparation_options.clone(),
        TemplateSyntaxMode::Standard,
        None,
        CustomElementMatcher::from_static_predicate(|_| false),
        CodegenOptions {
            filename: "Recorded.vue".into(),
            ..Default::default()
        },
    );
    assert_eq!(diagnostics.len(), 0, "no diagnostics may be discarded");
    let public = if map {
        prepared_public
    } else {
        let (_, diagnostics, public) = compile(
            &arena,
            &source,
            DomCompilerOptions {
                source_map: false,
                ..preparation_options
            },
            TemplateSyntaxMode::Standard,
            None,
            CustomElementMatcher::from_static_predicate(|_| false),
            CodegenOptions {
                filename: "Recorded.vue".into(),
                ..Default::default()
            },
        );
        assert_eq!(diagnostics.len(), 0, "public diagnostics remain complete");
        public
    };
    let expected = normalize(&public);
    let routine = || {
        generate(
            &root,
            options.clone(),
            CodegenExperimentalOptions::default(),
            false,
            true,
        )
    };
    // This check is outside the window and makes scope/options mistakes fail.
    assert_eq!(
        normalize(&routine()),
        expected,
        "direct and public complete output"
    );
    let (allocated, metrics) = davinci_harness::alloc::measure_returning(routine);
    let metrics = metrics.expect("real counting allocator is installed");
    assert_eq!(
        normalize(&allocated),
        expected,
        "allocation probe complete output"
    );
    drop(allocated);
    let id = vize_l0::cstr!("cached_static_d{depth}_s{siblings}_map{map}");
    let mut emitter_ns = 0u128;
    let final_result = if instruction::requested() {
        assert_eq!(iterations, 1);
        instruction::initialize();
        instruction::measure(&id, routine)
    } else {
        let mut last = None;
        for _ in 0..iterations {
            let start = Instant::now();
            let result = black_box(routine());
            emitter_ns += start.elapsed().as_nanos();
            // Previous result destruction stays outside the measured interval.
            last = Some(result);
        }
        last.expect("positive iterations")
    };
    assert_eq!(
        normalize(&final_result),
        expected,
        "measured complete output"
    );
    println!(
        "{}",
        serde_json::json!({
            "id": id.as_str(), "depth": depth, "siblings": siblings, "map": map,
            "input": source.as_str(), "input_bytes": source.len(),
            "iterations": iterations, "emitter_ns": emitter_ns,
            "allocation_calls": metrics.calls,
            "allocation_peak_over_start": metrics.peak_bytes_over_start,
            "output": normalize(&final_result),
        })
    );
}
