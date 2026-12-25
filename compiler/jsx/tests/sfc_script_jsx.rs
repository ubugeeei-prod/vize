//! An SFC whose `<script lang="tsx">` or `lang="jsx"` mixes TypeScript with
//! JSX compiles in two steps, as Vize's bundler plugins run it: the SFC
//! compiler erases the TypeScript and keeps the JSX, as @vue/compiler-sfc
//! does, and the JSX lowering compiles that module. Each module here is the
//! whole lowered output.

use vize_compiler_jsx::{
    HostScope, JsxCompileConfig, JsxComponent, JsxLang, JsxOutputMode, VaporCompileOptions,
    compile_jsx,
};
use vize_compiler_sfc::{SfcCompileOptions, SfcParseOptions, compile_sfc, parse_sfc};
use vize_shared_lib::Allocator;

fn lower(source: &str, lang: JsxLang) -> vize_shared_lib::String {
    let descriptor = parse_sfc(source, SfcParseOptions::default()).expect("SFC");
    let sfc = compile_sfc(&descriptor, SfcCompileOptions::default()).expect("compile");
    assert!(sfc.errors.is_empty(), "{:?}", sfc.errors);
    let allocator = Allocator::new();
    let output = compile_jsx(&allocator, &sfc.code, lang, &JsxCompileConfig::default());
    assert!(output.diagnostics.is_empty(), "{:?}", output.diagnostics);
    output.module_code()
}

#[test]
fn a_tsx_setup_script_with_type_annotations_lowers_its_jsx() {
    assert_eq!(
        lower(
            "<script setup lang=\"tsx\">\nconst label: string = 'hi'\nconst node = () => <span>{label}</span>\n</script>\n",
            JsxLang::Tsx,
        ),
        r#"import { createElementVNode as _createElementVNode } from "vue"



const label = "hi";

export default {
  __name: 'anonymous',
  setup(__props, { expose: __expose }) {
  __expose();

const node = () => (() => {
return ((_ctx, _cache) => {
  return (_createElementVNode("span", null, [
    label
  ]))
})(undefined, [])
})();

return { label, node }
}

}"#
    );
}

#[test]
fn a_tsx_normal_script_with_type_annotations_lowers_its_jsx() {
    assert_eq!(
        lower(
            "<script lang=\"tsx\">\nconst identity = <T,>(value: T): T => value\nconst label: string = 'hi'\nexport default { render: () => <span>{identity(label) as string}</span> }\n</script>\n",
            JsxLang::Tsx,
        ),
        r#"import { createElementVNode as _createElementVNode } from "vue"

const identity = (value) => value;
const label = "hi";
export default { render: () => (() => {
return ((_ctx, _cache) => {
  return (_createElementVNode("span", null, [
    identity(label)
  ]))
})(undefined, [])
})() };
"#
    );
}

#[test]
fn a_jsx_normal_script_lowers_its_jsx() {
    assert_eq!(
        lower(
            "<script lang=\"jsx\">\nconst label = 'hi'\nexport default { render: () => <span>{label}</span> }\n</script>\n",
            JsxLang::Jsx,
        ),
        r#"import { createElementVNode as _createElementVNode } from "vue"


const label = 'hi'
export default { render: () => (() => {
return ((_ctx, _cache) => {
  return (_createElementVNode("span", null, [
    label
  ]))
})(undefined, [])
})() }
"#
    );
}

#[test]
fn a_scoped_sfc_marks_the_vapor_templates_of_its_own_component_only() {
    let templates = |component: &str| {
        let allocator = Allocator::new();
        let config = JsxCompileConfig {
            default_mode: JsxOutputMode::Vapor,
            vapor: VaporCompileOptions {
                host_scope: Some(HostScope {
                    component: component.into(),
                    scope_id: "data-v-1a2b3c4d".into(),
                }),
                ..Default::default()
            },
            ..Default::default()
        };
        let output = compile_jsx(
            &allocator,
            "const Helper = () => <i>helper</i>\nconst _sfc_main = () => <p class=\"a\"><b>own</b></p>\n",
            JsxLang::Jsx,
            &config,
        );
        assert!(output.diagnostics.is_empty(), "{:?}", output.diagnostics);
        output
            .components
            .into_iter()
            .map(|component| match component {
                JsxComponent::Vapor(component) => component.templates,
                JsxComponent::Vdom(_) | JsxComponent::Ssr(_) => panic!("expected Vapor output"),
            })
            .collect::<Vec<_>>()
    };
    assert_eq!(
        templates("_sfc_main"),
        [
            ["<i>helper</i>"],
            ["<p data-v-1a2b3c4d class=\"a\"><b data-v-1a2b3c4d>own</b></p>"],
        ]
    );
    assert_eq!(
        templates("Other"),
        [["<i>helper</i>"], ["<p class=\"a\"><b>own</b></p>"]]
    );
}
