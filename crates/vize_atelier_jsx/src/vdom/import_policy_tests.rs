//! The additive carrier is opt-in for ordinary roots, mandatory for new roles.

use super::*;

fn same_output(left: &VdomOutput, right: &VdomOutput) {
    assert!(!left.has_errors(), "{:?}", left.diagnostics);
    assert!(!right.has_errors(), "{:?}", right.diagnostics);
    assert_eq!(left.components.len(), right.components.len());
    for (left, right) in left.components.iter().zip(&right.components) {
        assert_eq!(left.component_name, right.component_name);
        assert_eq!(left.mode, right.mode);
        assert_eq!(left.code, right.code);
        assert_eq!(left.preamble, right.preamble);
        assert_eq!(left.map, right.map);
        assert_eq!(
            vize_l0::cstr!("{:?}", left.component_setup),
            vize_l0::cstr!("{:?}", right.component_setup)
        );
        assert_eq!(
            vize_l0::cstr!("{:?}", left.scoped_style),
            vize_l0::cstr!("{:?}", right.scoped_style)
        );
    }
    assert_eq!(
        vize_l0::cstr!("{:?}", left.diagnostics),
        vize_l0::cstr!("{:?}", right.diagnostics)
    );
}

#[test]
fn intrinsic_legacy_vdom_keeps_no_import_sidecar_and_exact_metadata() {
    let arena = Allocator::default();
    let source = "const _createVNode = 1; const App = () => <div>{value}</div>;";
    let fixed = compile_to_vdom_collecting::<false>(
        &arena,
        source,
        JsxLang::Jsx,
        VdomCompileOptions::default(),
    );
    assert!(fixed.dom_runtime_imports.is_empty());
    assert_eq!(fixed.dom_runtime_imports.capacity(), 0);
    let explicit =
        compile_to_vdom_with_imports(&arena, source, JsxLang::Jsx, VdomCompileOptions::default());
    assert_eq!(explicit.dom_runtime_imports.len(), 1);
    same_output(&fixed.output, &explicit.output);
    same_output(
        &fixed.output,
        &compile_to_vdom(&arena, source, JsxLang::Jsx, VdomCompileOptions::default()),
    );
}

#[test]
fn legacy_vdom_retains_actual_packets_and_aliases_for_new_use_roots() {
    for source in [
        "const App = (_createVNode) => <Widget/>;",
        "const App = (_Fragment) => <Fragment/>;",
        "const Local = C; const App = (_isSlot, _isVNode) => <Local>{makeSlots()}</Local>;",
        "const App = () => <div>{items.map(item => { const value = item.value; return <i>{value}</i>; })}</div>;",
    ] {
        for source_map in [false, true] {
            let arena = Allocator::default();
            let options = VdomCompileOptions {
                source_map,
                ..Default::default()
            };
            let fixed =
                compile_to_vdom_collecting::<false>(&arena, source, JsxLang::Jsx, options.clone());
            assert_eq!(fixed.dom_runtime_imports.len(), 1, "{source}");
            assert!(!fixed.dom_runtime_imports[0].imports.is_empty());
            let explicit =
                compile_to_vdom_with_imports(&arena, source, JsxLang::Jsx, options.clone());
            same_output(&fixed.output, &explicit.output);
            same_output(
                &fixed.output,
                &compile_to_vdom(&arena, source, JsxLang::Jsx, options),
            );
        }
    }
}

#[test]
fn ordinary_l2_entry_preserves_the_fixed_preamble_and_render_bytes() {
    let arena = Allocator::default();
    let source = "const App = () => <div/>;";
    let mut lowered = crate::runtime_aliases::lower_source_for_emit::<false>(
        &arena,
        arena.as_oxc(),
        source,
        JsxLang::Jsx,
        crate::LoweringOptions {
            babel: crate::lower::BabelLoweringOptions {
                vdom_lane: true,
                ..Default::default()
            },
            ..Default::default()
        },
    );
    let root = lowered.output.roots.pop().expect("one root");
    assert!(root.l2.as_ref().expect("native L2").native);
    let emit = l2_emit::try_emit_l2_vdom_collecting::<false>(
        &arena,
        root.l2,
        false,
        Some("App"),
        None,
        &VdomCompileOptions::default(),
        &VdomCompatOptions::default(),
    )
    .expect("ordinary root must use L2 rather than Relief fallback");
    assert!(emit.imports.is_none());
    assert_eq!(emit.map, None);
    assert_eq!(
        emit.preamble,
        "import { openBlock as _openBlock, createElementBlock as _createElementBlock } from \"vue\"\n"
    );
    assert_eq!(
        emit.code,
        "export function render(_ctx, _cache) {\n  return (_openBlock(), _createElementBlock(\"div\"))\n}"
    );
}
