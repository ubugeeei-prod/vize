use vize_atelier_core::lane::ScriptTables;
use vize_l0::{Allocator, String};

use crate::l2::L2Refusal;
use crate::{JsxLang, lower_source};

use super::super::{VdomCompatOptions, VdomCompileOptions, compile_root_to_vdom};

#[test]
fn component_v_model_emits_from_l2() {
    let source = "const A = () => <Input v-model={value} />;";
    let l2 = compile_case(
        source,
        EmitRoute::ForceL2,
        "component v-model projects to L2",
    );
    let relief = compile_case(
        source,
        EmitRoute::ForceRelief,
        "component v-model falls back to Relief",
    );

    assert_eq!(l2.preamble, relief.preamble);
    assert_eq!(l2.code, relief.code);
}

#[test]
fn component_v_model_static_arg_modifiers_emit_from_l2() {
    let source = "const A = () => <Input v-model={[value, \"foo\", [\"trim\"]]} />;";
    let l2 = compile_case(
        source,
        EmitRoute::ForceL2,
        "component v-model argument with modifiers projects to L2",
    );
    let relief = compile_case(
        source,
        EmitRoute::ForceRelief,
        "component v-model argument with modifiers falls back to Relief",
    );

    assert_eq!(l2.preamble, relief.preamble);
    assert_eq!(l2.code, relief.code);
}

#[test]
fn explicit_default_model_modifier_uses_lowered_name_in_both_routes() {
    let source = r#"const A = () => <Input v-model={[value, "modelValue", ["trim"]]} />;"#;
    let l2 = compile_case(
        source,
        EmitRoute::ForceL2,
        "explicit modifier prop projects to L2",
    );
    let relief = compile_case(
        source,
        EmitRoute::ForceRelief,
        "explicit modifier prop on Relief",
    );
    let expected = r#"export function render(_ctx, _cache) {
  const _component_Input = _resolveComponent("Input")

  return (_openBlock(), _createBlock(_component_Input, {
    modelValue: value,
    "onUpdate:modelValue": $event => ((value) = $event),
    modelValueModifiers: { trim: true }
  }, null, 8 /* PROPS */, ["modelValue", "onUpdate:modelValue"]))
}"#
    .replace("\n\n  return", "\n  \n  return");
    assert_eq!(l2.preamble, relief.preamble);
    assert_eq!(l2.code, expected);
    assert_eq!(relief.code, expected);
}

#[derive(Clone, Copy)]
enum EmitRoute {
    ForceL2,
    ForceRelief,
}

struct Output {
    preamble: String,
    code: String,
}

fn compile_case(source: &str, route: EmitRoute, projection: &str) -> Output {
    let allocator = Allocator::new();
    let mut lowered = lower_source(&allocator, allocator.as_oxc(), source, JsxLang::Jsx);
    assert!(!lowered.has_errors(), "{:?}", lowered.diagnostics);

    let script_tables: &ScriptTables =
        allocator.alloc_owned(ScriptTables::from_croquis(&lowered.analysis));
    let mut root = lowered.roots.pop().expect("one JSX root");
    assert!(lowered.roots.is_empty(), "expected exactly one JSX root");

    match route {
        EmitRoute::ForceL2 => {
            let l2 = root.l2.as_ref().expect(projection);
            assert!(super::root_is_supported(l2));
            root.root.children.clear();
        }
        EmitRoute::ForceRelief => root.l2 = Err(L2Refusal::UnsupportedChild),
    }

    let mut diagnostics = Vec::new();
    let component = compile_root_to_vdom(
        &allocator,
        root,
        script_tables,
        false,
        &VdomCompileOptions::default(),
        VdomCompatOptions::default(),
        &mut diagnostics,
        source,
    );
    assert!(diagnostics.is_empty(), "{diagnostics:?}");

    Output {
        preamble: component.preamble,
        code: component.code,
    }
}
