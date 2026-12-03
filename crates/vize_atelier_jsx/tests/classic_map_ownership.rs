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
