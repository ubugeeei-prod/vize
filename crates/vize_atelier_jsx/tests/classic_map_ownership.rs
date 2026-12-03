//! Original callback ownership must survive actual mounted Vue updates.

use serde_json::{Value, json};
use std::{
    io::Write,
    path::Path,
    process::{Command, Stdio},
};
use vize_atelier_jsx::{JsxCompileConfig, JsxLang, compile_jsx};
use vize_l0::Allocator;

#[test]
fn classic_callback_owners_match_babel_through_mounted_updates() {
    let cases: Value = serde_json::from_str(include_str!(
        "../../../tests/_fixtures/differential/jsx/classic-map-callback-ownership.json"
    ))
    .expect("independent original sources");
    let rows = cases.as_array().expect("six fixtures");
    assert_eq!(rows.len(), 6);
    let packets = rows
        .iter()
        .map(|case| {
            let source = case["source"].as_str().expect("original source");
            let allocator = Allocator::new();
            let result = compile_jsx(
                &allocator,
                source,
                JsxLang::Jsx,
                &JsxCompileConfig::default(),
            );
            assert!(result.diagnostics.is_empty(), "{:?}", result.diagnostics);
            assert_eq!(result.components.len(), 1);
            json!({ "id": case["id"], "construct": case["construct"], "source": source,
            "code": result.module_code(), "diagnostics": [] })
        })
        .collect::<Value>();
    let input = serde_json::to_vec(&packets).expect("complete compiler packets");
    if let Some(path) = std::env::var_os("VIZE_CLASSIC_MAP_MODULE_CAPTURE") {
        std::fs::write(path, &input).expect("retain compiler output before runtime");
    }
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let mut child = Command::new("node")
        .arg(root.join("tests/tooling/jsx-vapor-oracle/classic-map-ownership.ts"))
        .current_dir(&root)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("pinned Node and providers are required");
    child
        .stdin
        .take()
        .expect("oracle stdin")
        .write_all(&input)
        .expect("send complete packets");
    let output = child.wait_with_output().expect("mounted runtime result");
    assert!(
        output.status.success(),
        "{}\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    let receipt: Value = serde_json::from_slice(&output.stdout).expect("full runtime receipt");
    assert_eq!(receipt["cases"], 6);
    assert_eq!(receipt["phases"], 24);
}

#[test]
fn ordinary_sfc_callback_and_template_scopes_preserve_the_complete_ssr_module() {
    use vize_atelier_core::{CodegenOptions, TemplateSyntaxMode, options::CustomElementMatcher};
    use vize_atelier_sfc::{
        SfcCompileOptions, SfcParseOptions, SfcScriptOutputMode, compile_sfc_for_adapter, parse_sfc,
    };
    let source = include_str!(
        "../../../tests/_fixtures/differential/compiler/jsx-classic-map-scope-control-12477/Layout.vue.txt"
    );
    let parse = SfcParseOptions {
        filename: "Layout.vue".into(),
        ..Default::default()
    };
    let descriptor = parse_sfc(source, parse.clone()).expect("authored SFC scope control");
    let mut options = SfcCompileOptions {
        parse,
        ..Default::default()
    };
    options.script.id = Some("Layout.vue".into());
    options.template.id = Some("Layout.vue".into());
    options.template.ssr = true;
    options.template.compiler_options = Some(Default::default());
    options.style.id = "Layout.vue".into();
    let result = compile_sfc_for_adapter(
        &descriptor,
        options,
        TemplateSyntaxMode::Standard,
        CustomElementMatcher::default(),
        CodegenOptions::default(),
        SfcScriptOutputMode::SeparateTemplate,
    )
    .expect("ordinary SFC compiler");
    assert!(result.errors.is_empty(), "{:?}", result.errors);
    assert!(result.warnings.is_empty(), "{:?}", result.warnings);
    assert_eq!(
        result.code.as_str(),
        include_str!(
            "../../../tests/_fixtures/differential/compiler/jsx-classic-map-scope-control-12477/module.expected.txt"
        ),
        "complete independently frozen ordinary script/template scope control"
    );
}

#[test]
fn classic_map_helper_bindings_preserve_previously_accepted_public_modules() {
    for prefix in [
        "const _createElementVNode = 1;",
        "function unrelated(_createElementVNode) { return _createElementVNode; }",
        r"const \u005fcreateElementVNode = 1;",
        r"function unrelated(\u005fcreateElementVNode) { return \u005fcreateElementVNode; }",
        "const probe = () => _createElementVNode;",
        r"const probe = () => \u005fcreateElementVNode;",
        "const probe = () => eval('typeof _createElementVNode');",
        "const probe = () => (eval)('typeof _createElementVNode');",
    ] {
        let source = vize_l0::cstr!(
            "{prefix} const rows = [1]; const App = () => <ul>{{rows.map(function(value) {{ return <li title={{this.x}}/>; }})}}</ul>;"
        );
        let allocator = Allocator::new();
        let result = compile_jsx(
            &allocator,
            &source,
            JsxLang::Jsx,
            &JsxCompileConfig::default(),
        );
        assert!(result.diagnostics.is_empty(), "{:?}", result.diagnostics);
        assert_eq!(result.components.len(), 1);
        let code = result.module_code();
        assert!(!code.trim().is_empty());
        assert!(result.source_map().is_none());
        assert!(code.contains("_renderList("), "{code}");
        let parse_allocator = oxc_allocator::Allocator::default();
        let parsed =
            oxc_parser::Parser::new(&parse_allocator, &code, oxc_span::SourceType::mjs()).parse();
        assert!(!parsed.panicked);
        assert!(parsed.diagnostics.is_empty(), "{:?}", parsed.diagnostics);
    }
}
