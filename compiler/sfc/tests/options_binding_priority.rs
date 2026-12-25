//! Authored module/runtime counterexamples also assert the whole public packet.
use serde_json::{Value, json};
use vize_compiler_sfc::{SfcCompileOptions, SfcParseOptions, compile_sfc, parse_sfc};

#[test]
fn unknown_higher_groups_keep_the_actual_instance_binding_priority() {
    let pack: Value =
        serde_json::from_str(include_str!("fixtures/options-binding-priority/cases.json")).unwrap();
    let mut captured = Vec::new();
    for case in pack["cases"].as_array().unwrap() {
        let source = case["source"].as_str().unwrap();
        let script = source
            .split_once("<script>")
            .unwrap()
            .1
            .split_once("</script>")
            .unwrap()
            .0;
        let receiver = case["receiver"].as_str().unwrap();
        let parameters = if case["fullRenderParameters"].as_bool().unwrap() {
            "_ctx, _cache, $props, $setup, $data, $options"
        } else {
            "_ctx, _cache"
        };
        let descriptor = parse_sfc(source, SfcParseOptions::default()).unwrap();
        let result = compile_sfc(&descriptor, SfcCompileOptions::default()).unwrap();
        let rewritten = script.replacen("export default", "const _sfc_main =", 1);
        let expected = format!(
            "{rewritten}\nimport {{ toDisplayString as _toDisplayString, openBlock as _openBlock, createElementBlock as _createElementBlock }} from \"vue\"\n\nfunction _sfc_render({parameters}) {{\n  return (_openBlock(), _createElementBlock(\"p\", null, _toDisplayString({receiver}), 1 /* TEXT */))\n}}\n_sfc_main.render = _sfc_render\nexport default _sfc_main"
        );
        let actual = serde_json::to_value(&result).unwrap();
        assert_eq!(
            actual,
            json!({"code":expected,"css":null,"map":null,"errors":[],"warnings":[],"bindings":null,"macroArtifacts":[]}),
            "{}",
            case["id"]
        );
        captured.push(json!({"id":case["id"],"result":actual}));
    }
    assert_eq!(captured.len(), 71);
    // Optional runtime-driver output is the exact assertion packet, never a
    // second compiler invocation or a reconstructed fragment.
    if let Some(path) = std::env::var_os("VIZE_OPTIONS_BINDING_RUNTIME_OUTPUT") {
        std::fs::write(
            path,
            serde_json::to_vec_pretty(&json!({"rows":captured})).unwrap(),
        )
        .unwrap();
    }
}
