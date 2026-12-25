use vize_atelier_core::lane::ScriptTables;
use vize_shared_lib::{Allocator, String};

use crate::l2::L2Refusal;
use crate::{JsxLang, lower_source};

use super::super::{VdomCompatOptions, VdomCompileOptions, compile_root_to_vdom};

#[test]
fn element_v_html_emits_from_l2() {
    let source = "const A = () => <div v-html={raw} />;";
    let l2 = compile_case(source, EmitRoute::ForceL2, "v-html projects to L2");
    let relief = compile_case(
        source,
        EmitRoute::ForceRelief,
        "v-html falls back to Relief",
    );

    assert_eq!(l2.preamble, relief.preamble);
    assert_eq!(l2.code, relief.code);
}

#[test]
fn element_v_text_emits_from_l2() {
    let source = "const A = () => <div v-text={msg} />;";
    let l2 = compile_case(source, EmitRoute::ForceL2, "v-text projects to L2");
    let relief = compile_case(
        source,
        EmitRoute::ForceRelief,
        "v-text falls back to Relief",
    );

    assert_eq!(l2.preamble, relief.preamble);
    assert_eq!(l2.code, relief.code);
}

#[test]
fn component_v_slots_forwarding_emits_from_l2() {
    let source = "const A = () => <B v-slots={slots} />";
    let l2 = compile_case(source, EmitRoute::ForceL2, "forwarded slots project to L2");
    let relief = compile_case(
        source,
        EmitRoute::ForceRelief,
        "forwarded slots fall back to Relief",
    );

    assert_eq!(l2.preamble, relief.preamble);
    assert_eq!(l2.code, relief.code);
    assert!(
        l2.code
            .contains("_createBlock(_component_B, null, slots, 1024 /* DYNAMIC_SLOTS */)"),
        "{}",
        l2.code
    );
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
