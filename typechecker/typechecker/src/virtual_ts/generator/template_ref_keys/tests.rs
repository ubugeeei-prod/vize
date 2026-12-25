#![expect(clippy::string_slice, reason = "tests assert by panicking")]

use super::TemplateRefUsage;
use crate::virtual_ts::generator::setup_helpers::SetupHelperPlan;
use oxc_allocator::Allocator;
use oxc_parser::Parser;
use oxc_semantic::SemanticBuilder;
use oxc_span::SourceType;
use vize_carton::String;

fn usage(script: &str) -> TemplateRefUsage {
    usage_with_global(script, false)
}

fn usage_with_global(script: &str, configured_global: bool) -> TemplateRefUsage {
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, script, SourceType::ts()).parse();
    assert!(parsed.diagnostics.is_empty());
    let built = SemanticBuilder::new().build(&parsed.program);
    TemplateRefUsage::collect(
        &parsed.program,
        built.semantic.scoping(),
        script,
        crate::virtual_ts::TemplateRefOwnership {
            global: configured_global,
            imports_alias: false,
        },
    )
}

fn usage_with_imports_alias(script: &str, imports_alias: bool) -> TemplateRefUsage {
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, script, SourceType::ts()).parse();
    assert!(parsed.diagnostics.is_empty());
    let built = SemanticBuilder::new().build(&parsed.program);
    TemplateRefUsage::collect(
        &parsed.program,
        built.semantic.scoping(),
        script,
        crate::virtual_ts::TemplateRefOwnership {
            global: false,
            imports_alias,
        },
    )
}

#[test]
fn imports_alias_reexport_of_vue_infers_template_refs() {
    let script = "import { useTemplateRef } from '#imports'
const form = useTemplateRef('form')
";
    let plan = usage_with_imports_alias(script, true);
    assert!(plan.needs_registry());
    assert_eq!(plan.calls.len(), 1);
    assert!(plan.calls.iter().all(|call| call.imported));
    // Without provider evidence the alias keeps its own contract (#10980).
    assert!(!usage_with_imports_alias(script, false).needs_registry());
    for script in [
        "import type { useTemplateRef } from '#imports'
const form = useTemplateRef('form')
",
        "import { useTemplateRef } from '#app'
const form = useTemplateRef('form')
",
        "import { ref as useTemplateRef } from '#imports'
const form = useTemplateRef('form')
",
    ] {
        assert!(
            !usage_with_imports_alias(script, true).needs_registry(),
            "{script}"
        );
    }
}

fn generate(script: &str) -> String {
    generate_with_import("import { useTemplateRef } from 'vue';\n", script)
}

fn generate_with_import(import: &str, script: &str) -> String {
    let source = format!("{import}{script}");
    let usage = usage(&source);
    let script = source.as_str();
    let mut checks = usage.key_checks(true);
    let mut ts = crate::virtual_ts::TextBuf::default();
    let mut mappings = Vec::new();
    let mut start = 0;
    for line in script.split_inclusive('\n') {
        let end = start + line.len();
        checks.emit_for_line(&mut ts, &mut mappings, (start, end), &|offset| offset);
        let mut line = std::borrow::Cow::Borrowed(line);
        checks.specialize_line(&mut line, start, ts.len(), &|offset| offset);
        ts.push_str(&line);
        start = end;
    }
    for mapping in mappings {
        assert_eq!(
            ts[mapping.gen_range].replace('"', "'"),
            script[mapping.src_range]
        );
    }
    ts.strip_prefix(import).unwrap().into()
}

#[test]
fn owned_untyped_calls_infer_template_refs_inside_local_functions_too() {
    let script = "const a = useTemplateRef('a')\nfunction f() { useTemplateRef('inner') }\nconst g = () => useTemplateRef('arrow')\nuseTemplateRef(name)\nuseTemplateRef<HTMLElement>('typed')\nf()\ng()\n";
    let plan = usage_with_global(script, true);
    assert!(plan.needs_registry());
    let keys: Vec<_> = plan
        .calls
        .iter()
        .filter_map(|call| call.literal.as_ref())
        .map(|(literal, key)| (&script[literal.clone()], key.as_str()))
        .collect();
    assert_eq!(
        keys,
        [("'a'", "a"), ("'inner'", "inner"), ("'arrow'", "arrow")]
    );
    assert!(plan.key_checks(false).calls.is_empty());
    assert!(!usage("useTemplateRef<HTMLDivElement, 'custom'>('custom')").needs_registry());
    assert!(
        usage_with_global("function nested() { return useTemplateRef('box') }", true)
            .needs_registry()
    );
}

fn checked_keys(script: &str) -> Vec<String> {
    usage_with_global(script, true)
        .calls
        .iter()
        .filter_map(|call| call.literal.as_ref())
        .map(|(_, key)| key.clone())
        .collect()
}

/// A missing key is an error only where this instance runs the call: setup,
/// its callbacks, the default export's `setup`, and the local functions setup
/// reaches. Elsewhere the call is still inferred but its key is not checked.
#[test]
fn key_checks_follow_the_functions_this_instance_runs() {
    let script = "function useModal() { return useTemplateRef('modal') }\n\
        const useInner = () => useTemplateRef('inner')\n\
        function useOuter() { return useInner() }\n\
        function Comp() { return useTemplateRef('comp') }\n\
        function nested() { return useTemplateRef('nested') }\n\
        const api = { open() { return useTemplateRef('method') } }\n\
        onMounted(() => useTemplateRef('hook'))\n\
        const open = useModal()\n\
        useOuter()\n\
        void nested;\n";
    assert_eq!(checked_keys(script), ["modal", "inner", "hook"]);
    let plan = usage_with_global(script, true);
    assert_eq!(
        plan.calls.len(),
        6,
        "every owned call keeps its inferred signature"
    );
    for script in [
        "export default { setup() { return { el: useTemplateRef('el') } } }",
        "export default defineComponent({ setup: () => ({ el: useTemplateRef('el') }) })",
    ] {
        assert_eq!(checked_keys(script), ["el"], "{script}");
    }
    assert!(checked_keys("const options = { setup() { return useTemplateRef('el') } }").is_empty());
}

#[test]
fn exported_functions_keep_vues_signature_for_their_callers_templates() {
    for script in [
        "export function useBox() { return useTemplateRef('box') }",
        "export const useBox = () => useTemplateRef('box')",
        "function useBox() { return useTemplateRef('box') }\nexport { useBox }",
        "const useBox = () => useTemplateRef('box')\nexport { useBox as useArea }",
        "function useBox() { return useTemplateRef('box') }\nexport default useBox",
    ] {
        assert!(
            !usage_with_global(script, true).needs_registry(),
            "{script}"
        );
    }
    // A default-exported component's own `setup()` reads this template.
    assert!(
        usage_with_global(
            "export default { setup() { return { el: useTemplateRef('el') } } }",
            true
        )
        .needs_registry()
    );
}

#[test]
fn vue_namespace_members_infer_template_refs() {
    assert_eq!(
        generate_with_import(
            "import * as Vue from 'vue';\n",
            "const el = Vue.useTemplateRef('el')\nconst other = Other.useTemplateRef('other')\n"
        ),
        "void (null! as $TemplateRefs[\"el\"]); const el = __vizeInferRef('el')\nconst other = Other.useTemplateRef('other')\n"
    );
    for script in [
        "import * as Vue from 'my-vue'\nconst el = Vue.useTemplateRef('el')",
        "import type * as Vue from 'vue'\nconst el = Vue.useTemplateRef('el')",
        "import * as Vue from 'vue'\nconst el = Vue?.useTemplateRef('el')",
        "import * as Vue from 'vue'\nconst el = Vue.useTemplateRef<HTMLElement>('el')",
    ] {
        assert!(!usage(script).needs_registry(), "{script}");
    }
}

#[test]
fn multiline_calls_keep_key_checks_at_the_statement_and_preserve_typed_calls() {
    assert_eq!(
        generate(
            "const modal = useTemplateRef(\n  'modal')\nuseTemplateRef<{\n  close: () => void\n}>('typed')\nif (ok) {\n  useTemplateRef('nested')\n}\n"
        ),
        "void (null! as $TemplateRefs[\"modal\"]); const modal = __vizeInferRef(\n  'modal')\nuseTemplateRef<{\n  close: () => void\n}>('typed')\nvoid (null! as $TemplateRefs[\"nested\"]); if (ok) {\n  __vizeInferRef('nested')\n}\n"
    );
}

#[test]
fn a_statement_that_shares_its_first_line_keeps_existing_key_check_ownership() {
    assert_eq!(
        generate(
            "const a = [\n  1]; const b = useTemplateRef('b')\n  const c = useTemplateRef('c'), d = useTemplateRef('d')\n"
        ),
        "const a = [\n  1]; const b = __vizeInferRef('b')\nvoid (null! as $TemplateRefs[\"c\"]); void (null! as $TemplateRefs[\"d\"]);   const c = __vizeInferRef('c'), d = __vizeInferRef('d')\n"
    );
}

#[test]
fn helper_names_avoid_authored_bindings_and_unresolved_reads() {
    for prefix in ["const __vizeInferRef = 1;", "void __vizeInferRef;"] {
        let script =
            format!("{prefix}\nvoid __vize00000000;\nconst box = useTemplateRef('box');\n");
        let usage = usage_with_global(&script, true);
        assert_eq!(usage.helper_name(), "__vize00000001");
        assert_eq!(usage.helper_name().len(), "useTemplateRef".len());
        assert_eq!(
            generate(&script),
            format!(
                "{prefix}\nvoid __vize00000000;\nvoid (null! as $TemplateRefs[\"box\"]); const box = __vize00000001('box');\n"
            )
        );
    }
}

#[test]
fn authored_helpers_and_nested_shadow_bindings_are_not_specialized() {
    for script in [
        "function useTemplateRef(key: string) { return key; }\nconst ref = useTemplateRef('user');",
        "import { useTemplateRef } from 'other';\nconst ref = useTemplateRef('user');",
        "import { useTemplateRef } from 'vue';\n{ const useTemplateRef = (key: string) => key; useTemplateRef('user'); }",
    ] {
        let plan = SetupHelperPlan::collect(
            &vize_semantic::Croquis::default(),
            Some(script),
            false,
            Default::default(),
        );
        assert!(!plan.template_refs.needs_registry(), "{script}");
    }
    let script = "import { useTemplateRef } from 'vue';\nconst ref = useTemplateRef('box');";
    let plan = SetupHelperPlan::collect(
        &vize_semantic::Croquis::default(),
        Some(script),
        false,
        Default::default(),
    );
    assert!(plan.template_refs.needs_registry());
}

#[test]
fn vue_import_aliases_keep_exact_source_positions_after_short_callees() {
    let script = "import { useTemplateRef as r } from 'vue';\nconst button = r('button'); const typed = r<HTMLElement>('typed');\n";
    let usage = usage(script);
    assert!(usage.needs_registry());
    let start = script.find("const button").unwrap();
    let mut line = std::borrow::Cow::Borrowed(&script[start..]);
    let spans = usage
        .key_checks(true)
        .specialize_line(&mut line, start, 100, &|offset| offset + 20);
    assert_eq!(
        line,
        "const button = __vizeInferRef('button'); const typed = r<HTMLElement>('typed');\n"
    );
    for span in spans {
        let generated = &line[span.gen_range.start - 100..span.gen_range.end - 100];
        let authored = &script[span.src_range.start - 20..span.src_range.end - 20];
        assert!(generated == authored || generated == "__vizeInferRef" && authored == "r");
    }
}

#[test]
fn rewritten_aliases_keep_only_their_used_imports_live() {
    let script = "import { useTemplateRef as r, useTemplateRef as unused } from 'vue';\nconst first = r('first'); const second = r('second');\n";
    let plan = usage(script);
    let mut anchors = crate::virtual_ts::TextBuf::default();
    plan.emit_import_anchors(&mut anchors);
    assert_eq!(anchors, "void r;\n");
    let mut implicit = crate::virtual_ts::TextBuf::default();
    usage("const first = useTemplateRef('first');").emit_import_anchors(&mut implicit);
    assert!(implicit.is_empty());
}

#[test]
fn escaped_composable_callees_preserve_authored_spelling() {
    let script = "const target = useTemplateRe\\u0066('target');\n";
    assert_eq!(
        generate(script),
        "void (null! as $TemplateRefs[\"target\"]); const target = __vizeInferRef('target');\n"
    );
}

#[test]
fn irregular_exports_compose_callee_and_props_assertion_mappings() {
    use crate::virtual_ts::generator::{
        irregular_default::IrregularDefault, options_api::analyze_options_api_script,
        options_api_props_identifiers::PropsConstAssertions,
    };
    use crate::virtual_ts::mapping::{
        map_generated_offset_to_source, mapping_for_generated_offset,
    };
    for (import, line, expected) in [
        (
            "import { useTemplateRef } from 'vue';",
            "const el = useTemplateRef('el'); export /* gap */ default { name: 'A' }; const after: number = 'bad';",
            "const el = __vizeInferRef('el'); const __default__ = __vizeDefineComponent(       /* gap */         { name: 'A' }); const after: number = 'bad';\n",
        ),
        (
            "import { useTemplateRef as r } from 'vue';",
            "const el = r('el'); export /* gap */ default { name: 'A' }; const after: number = 'bad';",
            "const el = __vizeInferRef('el'); const __default__ = __vizeDefineComponent(       /* gap */         { name: 'A' }); const after: number = 'bad';\n",
        ),
        (
            "import { useTemplateRef as r } from 'vue';",
            "const props = { label: String }; const el = r('el'); export /* gap */ default { props }; const after: number = 'bad';",
            "const props = { label: String } as const; const el = __vizeInferRef('el'); const __default__ = __vizeDefineComponent(       /* gap */         { props }); const after: number = 'bad';\n",
        ),
    ] {
        let script = vize_carton::cstr!("{import}\n{line}");
        let line_start = import.len() + 1;
        let facts = analyze_options_api_script(None, &script, true, false);
        let rewrite = IrregularDefault::new(&script, &facts).unwrap();
        let mut assertions = PropsConstAssertions::new(&script, true);
        let offsets = assertions.take_line_offsets(line_start, script.len());
        let projected = rewrite.project_line(line, line_start, offsets).unwrap();
        let plan = usage(&script);
        let checks = plan.key_checks(true);
        let mut generated = crate::virtual_ts::TextBuf::default();
        let mut mappings = Vec::new();
        projected.emit(&mut generated, &mut mappings, &checks, line_start, &|x| x);
        assert_eq!(generated.as_str(), expected);
        for token in ["'el'", "after", "'bad'"] {
            let offset = generated.as_str().find(token).unwrap();
            let mapping = mapping_for_generated_offset(&mappings, offset).unwrap();
            assert_eq!(
                map_generated_offset_to_source(mapping, offset),
                script.find(token).unwrap()
            );
        }
    }
}

#[test]
fn ambient_callees_remain_owned_and_only_real_vue_contracts_are_specialized() {
    let script = "const target = useTemplateRe\\u0066('target');\n";
    let usage = usage_with_global(script, true);
    let mut checks = usage.key_checks(true);
    let mut generated = crate::virtual_ts::TextBuf::default();
    let mut mappings = Vec::new();
    checks.emit_for_line(&mut generated, &mut mappings, (0, script.len()), &|n| n);
    checks.emit_line(
        &mut generated,
        &mut mappings,
        std::borrow::Cow::Borrowed(script),
        (0, script),
        &|n| n,
    );
    assert_eq!(
        generated,
        "void (null! as (__vizeInferRefIsVue extends true ? $TemplateRefs : Record<string, never>)[\"target\"]); const target = (useTemplateRe\\u0066 as __vizeInferRefGlobal)('target');\n\n"
    );
    let callee = mappings
        .iter()
        .flat_map(|mapping| &mapping.sub_spans)
        .find(|span| &script[span.src_range.clone()] == "useTemplateRe\\u0066")
        .unwrap();
    assert_eq!(&generated[callee.gen_range.clone()], "useTemplateRe\\u0066");
}

#[test]
fn ambient_signature_is_not_vue_ownership() {
    let mut helpers = crate::virtual_ts::TextBuf::default();
    usage("const target = useTemplateRef('target');\n").emit_inference_helpers(&mut helpers);
    assert_eq!(helpers, "");
    let imported = generate(
        "import { useTemplateRef } from 'vue';\nconst target = useTemplateRef('target');\n",
    );
    assert_eq!(
        imported.matches("__vizeInferRef('target')").count(),
        1,
        "{imported}"
    );
}

#[test]
fn generated_global_type_names_cannot_capture_authored_names() {
    for suffix in ["Source", "IsVue", "Global"] {
        let script = format!("type __vizeInferRef{suffix} = string;\nuseTemplateRef('target');");
        assert_ne!(
            usage_with_global(&script, true).helper_name(),
            "__vizeInferRef"
        );
    }
}

#[test]
fn unowned_global_calls_retain_the_complete_authored_line_and_one_mapping() {
    for script in [
        "const target = useTemplateRef('target');\n",
        "const target = useTemplateRe\\u0066('target');\n",
    ] {
        let usage = usage(script);
        assert_eq!(usage.needs_registry(), false);
        assert_eq!(usage.helper_name(), "");
        let mut helpers = crate::virtual_ts::TextBuf::default();
        usage.emit_inference_helpers(&mut helpers);
        assert_eq!(helpers, "");
        let mut generated = crate::virtual_ts::TextBuf::default();
        let mut mappings = Vec::new();
        let mut checks = usage.key_checks(true);
        checks.emit_for_line(&mut generated, &mut mappings, (0, script.len()), &|n| n);
        checks.emit_line(
            &mut generated,
            &mut mappings,
            std::borrow::Cow::Borrowed(script),
            (0, script),
            &|n| n,
        );
        assert_eq!(generated, format!("{script}\n"));
        assert_eq!(
            mappings,
            [crate::virtual_ts::VizeMapping {
                gen_range: 0..script.len(),
                src_range: 0..script.len(),
                sub_spans: Vec::new(),
            }]
        );
    }
}

#[test]
fn admitted_globals_need_no_unmapped_source_lookup() {
    let plan = usage_with_global("const target = useTemplateRef('target');\n", true);
    let mut helpers = crate::virtual_ts::TextBuf::default();
    plan.emit_inference_helpers(&mut helpers);
    assert_eq!(
        helpers,
        "  type __vizeInferRefIsVue = true;\n  type __vizeInferRefGlobal = $UseTemplateRef;\n"
    );
    let imported = usage("import { useTemplateRef } from 'vue';\nuseTemplateRef('target');\n");
    helpers.clear();
    imported.emit_inference_helpers(&mut helpers);
    assert_eq!(
        helpers,
        "  const __vizeInferRef = (undefined as unknown as $UseTemplateRef);\n"
    );
}
