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

#[test]
fn local_prototype_forms_keep_the_complete_public_compiler_packet() {
    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Case {
        id: String,
        script: String,
        native_keys: Vec<String>,
    }
    #[derive(serde::Deserialize)]
    struct Pack {
        cases: Vec<Case>,
    }
    let pack: Pack = serde_json::from_str(include_str!(
        "../../../davinci/vize_l2/tests/fixtures/vue_options_prototype_returns.json"
    ))
    .unwrap();
    assert_eq!(pack.cases.len(), 7);
    for case in pack.cases {
        let source = format!(
            "<script>{}</script><template><div>{{{{ __proto__ }}}} {{{{ localOnly }}}} {{{{ moduleOnly }}}}</div></template>",
            case.script
        );
        let descriptor =
            parse_sfc(&source, SfcParseOptions::default()).expect("original prototype SFC");
        let result = compile_sfc(&descriptor, SfcCompileOptions::default())
            .expect("complete prototype SFC compilation");
        let (params, proto, local) = if case.native_keys.is_empty() {
            ("_ctx, _cache", "_ctx.__proto__", "_ctx.localOnly")
        } else {
            assert_eq!(case.native_keys, ["__proto__", "localOnly"]);
            (
                "_ctx, _cache, $props, $setup, $data, $options",
                "$data.__proto__",
                "$data.localOnly",
            )
        };
        let rewritten = case
            .script
            .replacen("export default", "const _sfc_main =", 1);
        let code = format!(
            "{rewritten}\nimport {{ toDisplayString as _toDisplayString, openBlock as _openBlock, createElementBlock as _createElementBlock }} from \"vue\"\n\nfunction _sfc_render({params}) {{\n  return (_openBlock(), _createElementBlock(\"div\", null, _toDisplayString({proto}) + \" \" + _toDisplayString({local}) + \" \" + _toDisplayString(_ctx.moduleOnly), 1 /* TEXT */))\n}}\n_sfc_main.render = _sfc_render\nexport default _sfc_main"
        );
        assert_eq!(
            serde_json::to_value(result).unwrap(),
            serde_json::json!({
                "code":code,"css":null,"map":null,"errors":[],"warnings":[],"bindings":null,"macroArtifacts":[],
            }),
            "{}",
            case.id
        );
    }
}
