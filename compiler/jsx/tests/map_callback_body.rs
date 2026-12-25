//! A source-owned single JSX return preserves valid Array#map callbacks.

use serde_json::{Value, json};
use std::{
    io::Write,
    path::Path,
    process::{Command, Stdio},
};
use vize_compiler_jsx::{JsxCompileConfig, JsxLang, compile_jsx};
use vize_shared_lib::Allocator;

#[test]
fn map_callback_body_and_third_argument_survive_native_vdom() {
    let cases = [
        (
            "prefix",
            "const App = () => <ul>{state.items.map((value) => { const label = value.toUpperCase(); state.read(label); return <li>{label}</li>; })}</ul>;",
        ),
        (
            "third",
            "const App = () => <ul>{state.items.map(function(value, index, all) { return <li>{state.read(all === state.items ? value : 'wrong-array')}{index}:{all.length}</li>; })}</ul>;",
        ),
        (
            "default",
            "const App = () => <ul>{state.items.map((value = state.read('fallback')) => <li>{value}</li>)}</ul>;",
        ),
        (
            "rest",
            "const App = () => <ul>{state.items.map((...args) => <li>{state.read(args[2] === state.items ? args[0] : 'wrong-array')}{args.length}</li>)}</ul>;",
        ),
    ];
    let allocator = Allocator::new();
    let packets: Vec<_> = cases
        .iter()
        .map(|(id, source)| {
            let result = compile_jsx(
                &allocator,
                source,
                JsxLang::Jsx,
                &JsxCompileConfig::default(),
            );
            assert!(
                result.diagnostics.is_empty(),
                "{id}: {:?}",
                result.diagnostics
            );
            assert_eq!(result.components.len(), 1, "{id}");
            json!({ "id": id, "source": source, "code": result.module_code() })
        })
        .collect();
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let mut child = Command::new("node")
        .arg(root.join("tests/tooling/jsx-vapor-oracle/map-callback-body.ts"))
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
        .write_all(&serde_json::to_vec(&packets).expect("compiler packets"))
        .expect("send compiler packets");
    let output = child.wait_with_output().expect("mounted runtime receipt");
    assert!(
        output.status.success(),
        "{}\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    let receipt: Value = serde_json::from_slice(&output.stdout).expect("full runtime receipt");
    assert_eq!(receipt, json!({ "cases": 4, "phases": 16 }));
}
