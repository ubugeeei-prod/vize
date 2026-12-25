//! Binding controls within the rule's existing canonical Vue import policy.

use vize_linter::Linter;
use vize_linter_rule::lint_result::LintResult;

const RULE: &str = "script/prefer-use-template-ref";

fn lint_sfc(sfc: &str) -> LintResult {
    Linter::new()
        .with_enabled_rules(Some(vec![RULE.into()]))
        .lint_sfc(sfc, "Bindings.vue")
}

fn starts(sfc: &str) -> Vec<u32> {
    lint_sfc(sfc)
        .diagnostics
        .iter()
        .map(|diagnostic| {
            assert_eq!(diagnostic.rule_name, RULE);
            diagnostic.start
        })
        .collect()
}

#[test]
fn canonical_named_and_namespace_imports_require_their_actual_binding() {
    for package in [
        "vue",
        "@vue/composition-api",
        "@nuxtjs/composition-api",
        "#imports",
    ] {
        for namespace in [false, true] {
            let (import, call, shadow) = if namespace {
                (
                    format!("import * as tools from '{package}'"),
                    "tools.ref(null)",
                    "const tools = { ref: value => ({ value }) };",
                )
            } else {
                (
                    format!("import {{ ref as makeRef }} from '{package}'"),
                    "makeRef(null)",
                    "function makeRef(value) { return { value } }",
                )
            };
            for shadowed in [false, true] {
                let declaration = if shadowed { shadow } else { "" };
                let sfc = format!(
                    "<script>\n{import}\nexport default {{ setup() {{ {declaration} const root = {call}; return {{ root }} }} }}\n</script>\n<template><div ref=\"root\" /></template>\n"
                );
                let expected = if shadowed {
                    vec![]
                } else {
                    vec![sfc.find(call).unwrap() as u32]
                };
                assert_eq!(
                    starts(&sfc),
                    expected,
                    "{package} namespace={namespace} shadowed={shadowed}"
                );
            }
        }
    }
}

#[test]
fn sibling_vue_imports_apply_only_to_unshadowed_setup_references() {
    for namespace in [false, true] {
        let (import, call, shadow) = if namespace {
            (
                "import * as tools from 'vue'",
                "tools.ref(null)",
                "const tools = { ref: value => ({ value }) };",
            )
        } else {
            (
                "import { ref as makeRef } from 'vue'",
                "makeRef(null)",
                "function makeRef(value) { return { value } }",
            )
        };
        for shadowed in [false, true] {
            let declaration = if shadowed { shadow } else { "" };
            let sfc = format!(
                "<script>\n{import}\n</script>\n<script setup>\n{declaration}\nconst root = {call}\n</script>\n<template><div ref=\"root\" /></template>\n"
            );
            let expected = if shadowed {
                vec![]
            } else {
                vec![sfc.find(call).unwrap() as u32]
            };
            assert_eq!(
                starts(&sfc),
                expected,
                "namespace={namespace} shadowed={shadowed}"
            );
        }
    }
}

#[test]
fn foreign_wrappers_and_project_aliases_remain_unsupported() {
    for package in [
        "@vue/runtime-core",
        "@vue/runtime-dom",
        "@vue/reactivity",
        "vue-demi",
        "vue-termui",
        "nativescript-vue",
        "./tools",
        "@common/utils/vueTools",
    ] {
        let sfc = format!(
            "<script setup>\nimport {{ ref }} from '{package}'\nconst root = ref(null)\n</script>\n<template><div ref=\"root\" /></template>\n"
        );
        assert_eq!(starts(&sfc), Vec::<u32>::new(), "{package}");
    }
}

#[test]
fn reports_a_ref_whose_name_only_a_nested_binding_writes() {
    // The helper's own `input` (a DOM element) and its parameter shadow the
    // template ref; their `.value` writes never reach the ref.
    let sfc = include_str!(
        "../../../../../tests/_fixtures/differential/linter/prefer-use-template-ref-identity/ShadowedValueWrite.vue.txt"
    );
    let result = lint_sfc(sfc);
    let call = sfc
        .find("shallowRef<HTMLInputElement>()")
        .expect("declaration");
    assert_eq!(
        result
            .diagnostics
            .iter()
            .map(|diagnostic| (diagnostic.rule_name, diagnostic.start, diagnostic.end))
            .collect::<Vec<_>>(),
        vec![(
            "script/prefer-use-template-ref",
            call as u32,
            (call + "shallowRef<HTMLInputElement>()".len()) as u32
        )]
    );
}

#[test]
fn a_write_through_the_ref_binding_inside_a_nested_scope_keeps_it() {
    let sfc = r#"<script>
import { defineComponent, ref } from 'vue'
export default defineComponent({
  setup() {
    const input = ref(null)
    const other = ref(null)
    function set() {
      const other = { value: '' }
      other.value = 'x'
      input.value = null
    }
    return { input, other, set }
  },
})
</script>
<template><input ref="input" /><input ref="other" /></template>
"#;
    let result = lint_sfc(sfc);
    let other = sfc.find("const other = ref(null)").expect("other") + "const other = ".len();
    assert_eq!(
        result
            .diagnostics
            .iter()
            .map(|diagnostic| (diagnostic.rule_name, diagnostic.start))
            .collect::<Vec<_>>(),
        vec![("script/prefer-use-template-ref", other as u32)]
    );
}
