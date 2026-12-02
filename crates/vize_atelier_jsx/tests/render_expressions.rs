//! Original host expressions preserve every callback binding and side effect.
#![expect(
    clippy::expect_used,
    clippy::disallowed_macros,
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "complete compiler packets execute the pinned independent Babel oracle"
)]

use serde_json::{Value, json};
use std::{path::Path, process::Command};
use vize_atelier_jsx::{JsxCompileConfig, JsxLang, compile_jsx};
use vize_l0::Allocator;

#[test]
fn host_render_expressions_preserve_callbacks_and_complete_mounted_traces() {
    let corpus: Value = serde_json::from_str(include_str!("render_expressions/corpus.json"))
        .expect("original host-expression cases");
    let mut cases = Vec::new();
    for row in corpus["cases"].as_array().expect("cases") {
        let source = row["source"].as_str().expect("source");
        for mapped in [false, true] {
            let allocator = Allocator::new();
            let mut config = JsxCompileConfig::default();
            config.vdom.source_map = mapped;
            let output = compile_jsx(&allocator, source, JsxLang::Jsx, &config);
            cases.push(json!({
                "id": row["id"], "source": source, "mapped": mapped,
                "code": output.module_code(), "map": output.source_map(),
                "diagnostics": output.diagnostics.iter().map(|diagnostic| json!({
                    "message": diagnostic.message.as_str(), "start": diagnostic.start,
                    "end": diagnostic.end, "error": diagnostic.is_error(),
                })).collect::<Vec<_>>(),
            }));
        }
    }
    let directory =
        std::env::temp_dir().join(format!("vize-render-expressions-{}", std::process::id()));
    std::fs::create_dir_all(&directory).expect("capture directory");
    let input = directory.join("modules.json");
    let trace = directory.join("trace.json");
    std::fs::write(
        &input,
        serde_json::to_vec_pretty(&cases).expect("complete compiler packets"),
    )
    .expect("capture before assertions");
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let result = Command::new("node")
        .arg(root.join("tests/tooling/jsx-vapor-oracle/render-expressions.ts"))
        .arg(&input)
        .arg(&trace)
        .current_dir(root)
        .output()
        .expect("pinned mounted oracle");
    std::fs::write(directory.join("stdout.txt"), &result.stdout).expect("stdout");
    std::fs::write(directory.join("stderr.txt"), &result.stderr).expect("stderr");
    assert!(
        result.status.success(),
        "{}\n{}",
        String::from_utf8_lossy(&result.stdout),
        String::from_utf8_lossy(&result.stderr)
    );
    let receipt: Value = serde_json::from_slice(&result.stdout).expect("complete receipt");
    assert_eq!(receipt["cases"], 24);
    assert_eq!(receipt["phasesPerRoute"], 5);
}
