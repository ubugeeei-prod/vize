//! Preserve live JSX branch adoption while historical goldens remain immutable.
#![expect(
    clippy::disallowed_macros,
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "runtime regression uses complete JSON packets and process assertions"
)]

use serde_json::json;
use std::{
    io::Write,
    path::Path,
    process::{Command, Stdio},
};
use vize_compiler_jsx::{JsxLang, VaporCompileOptions, compile_to_vapor};
use vize_shared_lib::Allocator;

#[test]
fn retained_jsx_else_if_shape_hydrates_every_branch_against_the_official_compiler() {
    let branches = "<p v-if=\"data === 'a'\">foo</p><em v-else-if=\"data === 'b'\">bar</em><span v-else>baz</span>";
    let jsx =
        "{state.data === 'a' ? <p>foo</p> : state.data === 'b' ? <em>bar</em> : <span>baz</span>}";
    let mut cases = Vec::new();
    for (open, close) in [("<div>", "</div>"), ("<main><div>", "</div></main>")] {
        let source = format!("const A = () => {open}{jsx}{close};");
        let allocator = Allocator::new();
        let output = compile_to_vapor(
            &allocator,
            &source,
            JsxLang::Jsx,
            VaporCompileOptions::default(),
        );
        assert!(!output.has_errors(), "{:?}", output.diagnostics);
        assert_eq!(output.components.len(), 1);
        let component = output.components.into_iter().next().expect("one renderer");
        let code = format!(
            "let state; export function bindState(value) {{ state = value; }}\n{}",
            component.code
        );
        cases.push(json!({"source":format!("{open}{branches}{close}"),"code":code}));
    }
    let script = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/tooling/support/vapor-parity/if-chain.ts");
    let mut child = Command::new("node")
        .arg(script)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("pinned runtime oracle");
    child
        .stdin
        .take()
        .expect("stdin")
        .write_all(json!({"cases":cases}).to_string().as_bytes())
        .expect("compiled cases");
    let output = child.wait_with_output().expect("runtime oracle exits");
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let receipt: serde_json::Value = serde_json::from_slice(&output.stdout).expect("receipt");
    assert_eq!(receipt["cases"], 2);
}
