//! Observe the complete public compiler result, including the template's actual
//! binding receiver, rather than reaching into the private binding helper.

use vize_atelier_sfc::{SfcCompileOptions, SfcParseOptions, compile_sfc, parse_sfc};

#[test]
fn local_return_declarations_supply_the_compiler_binding() {
    for (script, local, module) in [
        (
            "const state = { moduleOnly: 1 }; export default { data() { const state = { localOnly: 2 }; return state } }",
            "$data.localOnly",
            "_ctx.moduleOnly",
        ),
        (
            "const state = { moduleOnly: 1 }; export default { data(state) { return state } }",
            "_ctx.localOnly",
            "_ctx.moduleOnly",
        ),
        (
            "const state = { moduleOnly: 1 }; export default { data() { return state; var state = { unreachable: 1 } } }",
            "_ctx.localOnly",
            "_ctx.moduleOnly",
        ),
        (
            "const state = { moduleOnly: 1 }; export default { data() { { const unrelated = 1; } return state } }",
            "_ctx.localOnly",
            "$data.moduleOnly",
        ),
    ] {
        let source = format!(
            "<script>{script}</script><template><div>{{{{ localOnly }}}} {{{{ moduleOnly }}}}</div></template>"
        );
        let descriptor = parse_sfc(&source, SfcParseOptions::default()).expect("original SFC");
        let result = compile_sfc(&descriptor, SfcCompileOptions::default()).expect("compile SFC");
        let rewritten = script.replacen("export default", "const _sfc_main =", 1);
        let params = if local.starts_with("$data") || module.starts_with("$data") {
            "_ctx, _cache, $props, $setup, $data, $options"
        } else {
            "_ctx, _cache"
        };
        let expected = format!(
            "{rewritten}\nimport {{ toDisplayString as _toDisplayString, openBlock as _openBlock, createElementBlock as _createElementBlock }} from \"vue\"\n\nfunction _sfc_render({params}) {{\n  return (_openBlock(), _createElementBlock(\"div\", null, _toDisplayString({local}) + \" \" + _toDisplayString({module}), 1 /* TEXT */))\n}}\n_sfc_main.render = _sfc_render\nexport default _sfc_main"
        );
        assert_eq!(
            serde_json::to_value(result).expect("complete public compiler packet"),
            serde_json::json!({
                "code": expected,
                "css": null,
                "map": null,
                "errors": [],
                "warnings": [],
                "bindings": null,
                "macroArtifacts": [],
            }),
            "{script}",
        );
    }
}
