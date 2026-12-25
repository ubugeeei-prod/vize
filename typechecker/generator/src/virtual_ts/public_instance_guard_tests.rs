use super::VirtualTsOptions;
use super::helpers::{
    DECLARATION_HELPERS_DTS, SHARED_PREAMBLE_DTS, VUE_TYPE_HELPERS, generate_template_context,
};
use vize_carton::config::VueVersion;

const PUBLIC_BASE_GUARD: &str = "// @ts-ignore TS2694/TS2307: a `vue` without `ComponentPublicInstance` must degrade component public extras to unchecked, never error.";
const PUBLIC_BASE_ALIAS: &str = "type $ComponentPublicBase<I = import('vue').ComponentPublicInstance, C = import('vue').ComponentCustomProperties> = $PatternSafeOmit<I, '$props' | '$emit' | '$slots', symbol extends keyof C ? {} : C, '$' | '$data' | '$attrs' | '$refs' | '$root' | '$parent' | '$host' | '$el' | '$options' | '$forceUpdate' | '$nextTick' | '$watch'>;";
const TEMPLATE_CONTEXT_GUARD: &str = "    // @ts-ignore TS2694/TS2307: a `vue` without `ComponentPublicInstance` must degrade template context extras to unchecked, never error.";
const TEMPLATE_CONTEXT_ALIAS: &str = "    type __Ctx = import('vue').ComponentPublicInstance;";

#[test]
fn vue_public_input_contract_reaches_embedded_hoisted_and_declaration_helpers() {
    for (name, text) in [
        ("embedded", VUE_TYPE_HELPERS),
        ("hoisted", SHARED_PREAMBLE_DTS),
        ("declarations", DECLARATION_HELPERS_DTS),
    ] {
        assert_eq!(
            text.matches("type $PublicComponentInputProps = import('vue').VNodeProps & import('vue').AllowedComponentProps & import('vue').ComponentCustomProps;")
                .count(),
            1,
            "{name} must use Vue's single public prop authority"
        );
        assert!(
            text.contains("$FallthroughAttrs<T & Declared> & $PublicComponentInputProps"),
            "{name} must include that contract in listener inputs"
        );
        assert!(!text.contains("$ReservedComponentInputProps"));
    }

    let script = "defineProps<{ value: string }>()";
    let mut analyzer =
        vize_semantic::Analyzer::with_options(vize_semantic::AnalyzerOptions::full());
    analyzer.analyze_script_setup(script);
    let output = super::generate_virtual_ts_with_offsets_legacy_vue2(
        &analyzer.finish(),
        Some(script),
        None,
        0,
        0,
        &VirtualTsOptions::default(),
    );
    assert!(!output.code.contains("import('vue').PublicProps"));
    assert!(!output.code.contains("$PublicComponentInputProps"));
}

#[test]
fn component_public_base_degrades_when_vue_alias_omits_public_instance() {
    for (name, text) in [
        ("SHARED_PREAMBLE_DTS", SHARED_PREAMBLE_DTS),
        ("VUE_TYPE_HELPERS", VUE_TYPE_HELPERS),
    ] {
        assert_guarded_public_base(name, text);
    }

    let context = generate_template_context(
        &VirtualTsOptions::default(),
        VueVersion::V3,
        false,
        false,
        (None, None, None),
        None,
    );
    let lines = context.lines().collect::<Vec<_>>();
    let alias_line = lines
        .iter()
        .position(|line| *line == TEMPLATE_CONTEXT_ALIAS)
        .expect("template context must use Vue's public instance helper");
    assert_eq!(
        lines[alias_line - 1],
        TEMPLATE_CONTEXT_GUARD,
        "template context must guard the public instance helper"
    );
}

fn assert_guarded_public_base(name: &str, text: &str) {
    let lines = text.lines().collect::<Vec<_>>();
    let alias_lines = lines
        .iter()
        .enumerate()
        .filter(|(_, line)| **line == PUBLIC_BASE_ALIAS)
        .map(|(index, _)| index)
        .collect::<Vec<_>>();
    assert_eq!(
        alias_lines.len(),
        1,
        "{name} must name Vue's public instance helper exactly once"
    );
    assert_eq!(
        lines[alias_lines[0] - 1],
        PUBLIC_BASE_GUARD,
        "{name} must guard it"
    );
}

#[test]
fn listener_input_metadata_is_modern_only_and_legacy_keeps_constructor_inference() {
    let allocator = vize_carton::Allocator::new();
    let script = "import Child from './Child.vue';";
    let (root, errors) =
        vize_parser::parse(&allocator, r#"<Child :value="'text'" @close="() => {}" />"#);
    assert!(errors.is_empty());
    let mut analyzer =
        vize_semantic::Analyzer::with_options(vize_semantic::AnalyzerOptions::full());
    analyzer.analyze_script_setup(script);
    analyzer.analyze_template(&root);
    let summary = analyzer.finish();
    let modern = super::generate_virtual_ts(&summary, Some(script), Some(&root), 0);
    let legacy = super::generate_virtual_ts_with_offsets_legacy_vue2(
        &summary,
        Some(script),
        Some(&root),
        0,
        0,
        &VirtualTsOptions::default(),
    );
    assert!(
        modern
            .code
            .contains("type $EmitOwnedKeys<C> = $ComponentOwnKeys<")
    );
    assert!(modern.code.contains("type $ComponentOwnKeys<P = {}, E = {}> = keyof $PublicComponentInputProps | $ComponentMetadataKeys<P> | $ComponentMetadataKeys<E>;"));
    assert!(modern.code.contains("<A>(props: $EmitInput<P,"));
    assert!(
        legacy
            .code
            .contains("declare function __vizeConstructorEmitProps<P, E>")
    );
    assert_eq!(
        legacy
            .code
            .lines()
            .filter(|line| line.starts_with("type $NativeEmitPropsFactory<C> = "))
            .collect::<Vec<_>>(),
        [
            "type $NativeEmitPropsFactory<C> = C extends new (...args: any[]) => { $emit: any } ? ($EmitIsWide<C> extends true ? $LooseEmitPropsFactory<C> : typeof __vizeConstructorEmitProps) : $LooseEmitPropsFactory<C>;"
        ]
    );
    assert!(!legacy.code.contains("$EmitOwnedKeys"));
    assert!(!legacy.code.contains("$EmitInput<"));
    assert!(!legacy.code.contains("$PublicComponentInputProps"));
}
