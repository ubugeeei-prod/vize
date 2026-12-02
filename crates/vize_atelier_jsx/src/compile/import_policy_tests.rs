//! Storage-policy controls, separate from measured allocation qualification.

use super::*;

fn compile<const COLLECT: bool>(arena: &Allocator, source: &str) -> JsxCompileWithImports {
    compile_jsx_collecting::<COLLECT>(
        arena,
        source,
        JsxLang::Jsx,
        &JsxCompileConfig::default(),
        &BabelJsxOptions::default(),
        BabelJsxCustomizations::default(),
    )
}

fn same_output(left: &JsxCompileOutput, right: &JsxCompileOutput) {
    assert!(!left.has_errors(), "{:?}", left.diagnostics);
    assert!(!right.has_errors(), "{:?}", right.diagnostics);
    assert_eq!(left.module_code(), right.module_code());
    assert_eq!(left.source_map(), right.source_map());
    assert_eq!(left.components.len(), right.components.len());
    for (left, right) in left.components.iter().zip(&right.components) {
        assert_eq!(left.component_name(), right.component_name());
        assert_eq!(left.mode(), right.mode());
        assert_eq!(left.code(), right.code());
        assert_eq!(left.preamble(), right.preamble());
        assert_eq!(left.map(), right.map());
        assert_eq!(
            vize_l0::cstr!("{:?}", left.component_setup()),
            vize_l0::cstr!("{:?}", right.component_setup())
        );
        assert_eq!(
            vize_l0::cstr!("{:?}", left.scoped_style()),
            vize_l0::cstr!("{:?}", right.scoped_style())
        );
    }
    assert_eq!(
        vize_l0::cstr!("{:?}", left.diagnostics),
        vize_l0::cstr!("{:?}", right.diagnostics)
    );
}

#[test]
fn ordinary_legacy_module_keeps_no_import_sidecar_and_exact_output() {
    for source in [
        "const App = () => <div/>;",
        "const _createVNode = 1, _resolveComponent = 2; const App = () => <div><span>{value}</span></div>;",
        "const App = () => <ul>{items.map(item => <li>{item}</li>)}</ul>;",
    ] {
        let arena = Allocator::default();
        let fixed = compile::<false>(&arena, source);
        assert!(fixed.dom_runtime_imports.is_empty(), "{source}");
        assert_eq!(fixed.dom_runtime_imports.capacity(), 0);
        let explicit = compile::<true>(&arena, source);
        assert_eq!(explicit.dom_runtime_imports.len(), 1);
        assert!(!explicit.dom_runtime_imports[0].imports.is_empty());
        same_output(&fixed.output, &explicit.output);
        let public = compile_jsx(&arena, source, JsxLang::Jsx, &JsxCompileConfig::default());
        same_output(&fixed.output, &public);
    }
}

#[test]
fn legacy_module_consumes_actual_hygienic_imports_only_for_the_new_role_root() {
    let source = "const Plain = () => <div/>; const Modern = (_createVNode) => <Widget/>; const Tail = () => <span/>;";
    let arena = Allocator::default();
    let fixed = compile::<false>(&arena, source);
    assert_eq!(fixed.dom_runtime_imports.len(), 1);
    let packet = &fixed.dom_runtime_imports[0];
    assert_eq!(packet.root_index, 1);
    assert_eq!(
        packet.runtime,
        crate::DomRuntimeSource::Module("vue".into())
    );
    assert!(
        packet
            .imports
            .iter()
            .any(|import| import.export == "createVNode" && import.alias == "_createVNode$1")
    );
    assert!(
        fixed
            .output
            .module_code()
            .contains("createVNode as _createVNode$1")
    );
    let explicit = compile::<true>(&arena, source);
    assert_eq!(explicit.dom_runtime_imports.len(), 3);
    same_output(&fixed.output, &explicit.output);
    same_output(
        &fixed.output,
        &compile_jsx(&arena, source, JsxLang::Jsx, &JsxCompileConfig::default()),
    );
}
