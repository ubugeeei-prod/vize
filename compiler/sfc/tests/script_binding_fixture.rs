//! Complete emitted result for the differential escaped-binding input.

use davinci_test_support::golden_capture::capture_golden;
use vize_compiler_sfc::{SfcCompileOptions, SfcParseOptions, compile_sfc, parse_sfc};
use vize_compiler_vdom::DomCompilerOptions;
use vize_shared_lib::{String, cstr};

const INPUT: &str = include_str!(
    "../../../tests/_fixtures/differential/compiler/escaped-script-binding-identities/Layout.vue.txt"
);
const MODULE: &str = include_str!(
    "../../../tests/_fixtures/differential/compiler/escaped-script-binding-identities/module.expected.txt"
);
const RESULT: &str = include_str!(
    "../../../tests/_fixtures/differential/compiler/escaped-script-binding-identities/result.expected.json"
);

#[test]
fn escaped_script_binding_keeps_the_complete_original_ssr_result() -> Result<(), String> {
    let parse = SfcParseOptions {
        filename: "Layout.vue".into(),
        ..Default::default()
    };
    let descriptor = parse_sfc(INPUT, parse.clone()).map_err(|error| cstr!("parse: {error:?}"))?;
    let mut options = SfcCompileOptions {
        parse,
        ..Default::default()
    };
    options.script.id = Some("Layout.vue".into());
    options.template.id = Some("Layout.vue".into());
    options.template.ssr = true;
    options.template.compiler_options = Some(DomCompilerOptions::default());
    options.style.id = "Layout.vue".into();
    let result = compile_sfc(&descriptor, options).map_err(|error| cstr!("compile: {error:?}"))?;
    let packet = serde_json::to_value(&result).map_err(|error| cstr!("packet: {error}"))?;
    let bytes = serde_json::to_string_pretty(&packet).map_err(|error| cstr!("JSON: {error}"))?;
    capture_golden("script-binding-identities-result.expected.json", &bytes);
    capture_golden(
        "script-binding-identities-module.expected.txt",
        result.code.as_str(),
    );
    let expected: serde_json::Value =
        serde_json::from_str(RESULT).map_err(|error| cstr!("golden: {error}"))?;
    assert_eq!(packet, expected);
    assert_eq!(result.code.as_str(), MODULE);
    Ok(())
}
