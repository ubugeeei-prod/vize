use crate::{Allocator, JsxCompileConfig, JsxLang, compile_jsx_with_imports};

#[test]
fn original_scope_aliases_and_actual_imports_survive_the_module_assembler() {
    for mapped in [false, true] {
        for (source, export, alias) in [
            (
                r"const \u005fresolveComponent = 1; const render = () => <Widget/>;",
                "resolveComponent",
                "_resolveComponent$1",
            ),
            (
                "const render = (_createVNode) => <Widget/>;",
                "createVNode",
                "_createVNode$1",
            ),
            (
                "const render = (_Fragment) => <Fragment/>;",
                "Fragment",
                "_Fragment$1",
            ),
            (
                "const Local = ObjectComponent; const render = (_isSlot, _isVNode) => <Local>{makeSlots()}</Local>;",
                "isVNode",
                "_isVNode$1",
            ),
        ] {
            let arena = Allocator::default();
            let mut config = JsxCompileConfig::default();
            config.vdom.source_map = mapped;
            let compiled = compile_jsx_with_imports(&arena, source, JsxLang::Jsx, &config);
            assert!(
                !compiled.output.has_errors(),
                "{:?}",
                compiled.output.diagnostics
            );
            assert_eq!(compiled.dom_runtime_imports.len(), 1);
            let packet = &compiled.dom_runtime_imports[0];
            assert_eq!(packet.root_index, 0);
            assert_eq!(
                packet.runtime,
                super::DomRuntimeSource::Module("vue".into())
            );
            assert!(
                packet
                    .imports
                    .iter()
                    .any(|entry| entry.export == export && entry.alias == alias)
            );
            assert!(compiled.output.module_code().contains(alias));
            assert_eq!(compiled.output.source_map().is_some(), mapped);
            assert_eq!(compiled.output.components[0].map().is_some(), mapped);
        }
    }
}

#[test]
fn retained_and_legacy_typed_carriers_compose_through_strong_branch_admission() {
    for source in [
        "const Outer = C, A = C, B = C; const render = () => <Outer><A>{() => <i/>}</A><B>{(x: number) => <b>{x}</b>}</B></Outer>;",
        "const A = C; const render = () => <div>{flag ? <A>{() => <i/>}</A> : <b/>}</div>;",
        "const A = C; const render = () => <div>{items.map((item: Item) => <A>{() => <i/>}</A>)}</div>;",
    ] {
        for mapped in [false, true] {
            let arena = Allocator::default();
            let mut config = JsxCompileConfig::default();
            config.vdom.source_map = mapped;
            let compiled = compile_jsx_with_imports(&arena, source, JsxLang::Tsx, &config);
            assert!(
                !compiled.output.has_errors(),
                "{source}: {:?}",
                compiled.output.diagnostics
            );
            assert!(!compiled.output.module_code().is_empty());
            assert!(!compiled.dom_runtime_imports.is_empty());
            assert_eq!(compiled.output.source_map().is_some(), mapped);
        }
    }
}
