#![expect(clippy::string_slice, reason = "tests assert by panicking")]
use super::{
    SfcCroquisOptions, analyze_sfc_descriptor_resolved, analyze_sfc_descriptor_with_context,
};
use crate::{SfcParseOptions, parse_sfc};
use vize_semantic::ScopeKind;

#[test]
fn split_scripts_share_one_synthetic_script_offset_space() {
    let source = r#"<script lang="ts">
import PlainCard from './PlainCard.vue'
export interface PlainProps { label: string }
</script>
<script setup lang="ts" generic="T">
import { ref } from 'vue'
const count = ref(0)
</script>
"#;
    let descriptor = parse_sfc(source, SfcParseOptions::default()).unwrap();
    let analysis =
        analyze_sfc_descriptor_with_context(&descriptor, None, SfcCroquisOptions::full());
    let script = analysis.script_content_ref().unwrap();

    let plain_import = analysis
        .croquis
        .import_statements
        .iter()
        .find(|span| script[span.start as usize..span.end as usize].contains("PlainCard"));
    let setup_import = analysis
        .croquis
        .import_statements
        .iter()
        .find(|span| script[span.start as usize..span.end as usize].contains("{ ref }"));

    assert!(plain_import.is_some());
    assert!(setup_import.is_some());
    assert!(analysis.croquis.bindings.contains("PlainCard"));
    assert!(analysis.croquis.bindings.contains("count"));

    let plain_import_scope = analysis
        .croquis
        .scopes
        .iter()
        .find(|scope| {
            scope.kind == ScopeKind::ExternalModule
                && scope.bindings().any(|(name, _)| name == "PlainCard")
        })
        .expect("plain script import scope should be preserved");
    let plain_import_parent = plain_import_scope
        .parent()
        .and_then(|id| analysis.croquis.scopes.get_scope(id))
        .expect("plain script import scope should have a parent");
    assert_eq!(plain_import_parent.kind, ScopeKind::NonScriptSetup);

    let count_span = &analysis.croquis.binding_spans["count"];
    assert_eq!(
        &script[count_span.0 as usize..count_span.1 as usize],
        "count"
    );
    assert_eq!(
        analysis.script_source_offset(&descriptor, count_span.0),
        source.find("count").unwrap() as u32,
    );
}

#[test]
fn resolved_props_do_not_leak_runtime_option_keys_into_bindings() {
    let source = r#"<script setup lang="ts">
const props = defineProps({
  count: {
    type: Number,
    required: true,
    default: 0,
    validator: (value: number) => value >= 0,
  },
  label: String,
})
void props
</script>
"#;
    let descriptor = parse_sfc(source, SfcParseOptions::default()).unwrap();

    let analysis = analyze_sfc_descriptor_resolved(
        &descriptor,
        None,
        SfcCroquisOptions::full(),
        false,
        false,
        "App.vue",
    );

    assert!(analysis.croquis.bindings.contains("count"));
    assert!(analysis.croquis.bindings.contains("label"));
    for option in ["type", "required", "default", "validator"] {
        assert!(
            !analysis.croquis.bindings.contains(option),
            "runtime prop option {option:?} is not a setup binding: {:#?}",
            analysis.croquis.bindings
        );
    }
}

#[test]
fn compile_and_check_read_scripts_in_the_compile_language_only() {
    use super::{
        SfcScriptParses, analyze_sfc_descriptor, analyze_sfc_descriptor_with_template_reuse,
    };
    let tsx = |_: Option<&str>| oxc_span::SourceType::tsx();
    let analyze = |source: &str| {
        let descriptor = parse_sfc(source, SfcParseOptions::default()).unwrap();
        let options = SfcCroquisOptions::full();
        let compiled = analyze_sfc_descriptor(&descriptor, None, options);
        let allocator = oxc_allocator::Allocator::default();
        let scripts = SfcScriptParses::new(&allocator, &descriptor, tsx, None);
        let lenient = analyze_sfc_descriptor_with_template_reuse(&scripts, None, options, None);
        (
            compiled.bindings.contains("view"),
            lenient.bindings.contains("view"),
        )
    };
    // A lang-less script is JavaScript to Vue: its JSX does not parse there,
    // while a caller that passes a JSX language reads the binding.
    assert_eq!(
        analyze("<script setup>\nconst view = <div />\n</script>\n"),
        (false, true)
    );
    // Valid JavaScript reads identically in both languages.
    assert_eq!(
        analyze("<script setup>\nconst view = 1\n</script>\n"),
        (true, true)
    );
}

#[test]
fn the_compile_language_is_the_one_its_file_extension_names() {
    use super::SfcScriptParses;
    let named = |path: &str| oxc_span::SourceType::from_path(path).unwrap();
    for lang in [None, Some("js"), Some("ts")] {
        assert_eq!(SfcScriptParses::compile_language(lang), named("script.ts"));
    }
    for lang in [Some("jsx"), Some(" tsx ")] {
        assert_eq!(SfcScriptParses::compile_language(lang), named("script.tsx"));
    }
}
