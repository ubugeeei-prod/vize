//! SVG pre elements use namespace-aware creation and ordinary condensed text.

#![expect(
    clippy::disallowed_macros,
    clippy::disallowed_methods,
    clippy::disallowed_types,
    clippy::expect_used,
    clippy::indexing_slicing,
    reason = "runtime regression uses standard JSON process transport and assertions"
)]

use serde_json::json;
use std::{
    io::Write,
    path::Path,
    process::{Command, Stdio},
};
use vize_atelier_vapor::{VaporCompilerOptions, compile_vapor};
use vize_carton::Allocator;

#[test]
fn svg_pre_namespace_and_whitespace_match_the_official_runtime() {
    let report = include_str!(
        "../../../tests/_fixtures/differential/compiler/vapor-svg-pre-element/Layout.vue.txt"
    );
    let template = report
        .split_once("<template>")
        .expect("template")
        .1
        .split_once("</template>")
        .expect("template close")
        .0
        .trim();
    let sources = [
        template,
        r#"<svg><g><pre>

line</pre></g></svg>"#,
        r#"<svg><pre :title="title">{{msg}}</pre></svg>"#,
        r#"<svg><pre v-for="x in list" :key="x">{{x}}</pre></svg>"#,
        r#"<pre>

line</pre>"#,
        r#"<svg><foreignObject><pre>

line</pre></foreignObject></svg>"#,
    ];
    let mut cases = Vec::new();
    for retained in [false, true] {
        for (index, source) in sources.iter().enumerate() {
            let allocator = Allocator::new();
            let result = compile_vapor(
                &allocator,
                source,
                VaporCompilerOptions {
                    prefix_identifiers: true,
                    davinci_retained_lane: retained,
                    ..Default::default()
                },
            );
            assert!(
                result.error_messages.is_empty(),
                "{:?}",
                result.error_messages
            );
            cases.push(json!({ "id": format!("svg-pre-{index}-{retained}"), "source": source, "code": result.code.as_str(), "errors": [] }));
        }
    }
    let script = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/tooling/support/vapor-parity/run.ts");
    let mut child = Command::new("node")
        .arg(script)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("node runtime oracle");
    child
        .stdin
        .take()
        .expect("stdin")
        .write_all(
            json!({ "corpora": [{ "name": "vapor-svg-pre-element", "cases": cases }] })
                .to_string()
                .as_bytes(),
        )
        .expect("compiled cases");
    let output = child.wait_with_output().expect("runtime oracle exits");
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let receipt: serde_json::Value = serde_json::from_slice(&output.stdout).expect("receipt");
    assert_eq!(receipt["corpora"][0]["mount"]["different"], json!([]));
    assert_eq!(receipt["corpora"][0]["hydrate"]["different"], json!([]));
    assert_eq!(receipt["corpora"][0]["mount"]["cases"], 12);
}
