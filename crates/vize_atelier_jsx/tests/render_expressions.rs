//! Original host expressions preserve every callback binding and side effect.
#![expect(
    clippy::disallowed_macros,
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
    assert_eq!(receipt["cases"], cases.len());
    assert_eq!(receipt["phasesPerRoute"], 5);
}

#[test]
fn unrepresented_render_expression_options_and_scopes_refuse_explicitly() {
    for (source, lang, hoist, cache) in [
        (
            "const App = () => <ul>{items.map((item, index, all) => <li>{all.length}</li>)}</ul>;",
            JsxLang::Jsx,
            true,
            false,
        ),
        (
            "const App = () => <ul>{items.map((item, index, all) => <li>{all.length}</li>)}</ul>;",
            JsxLang::Jsx,
            false,
            true,
        ),
        (
            "const App = () => <ul>{items.map((item: Item, index, all) => <li>{all.length}</li>)}</ul>;",
            JsxLang::Tsx,
            false,
            false,
        ),
        (
            "const App = () => <ul>{items.map((item, index, all) => <Unbound>{all.length}</Unbound>)}</ul>;",
            JsxLang::Jsx,
            false,
            false,
        ),
        (
            "const App = () => <ul>{items.map((item, index, all) => <li v-once>{all.length}</li>)}</ul>;",
            JsxLang::Jsx,
            false,
            false,
        ),
    ] {
        let allocator = Allocator::new();
        let mut config = JsxCompileConfig::default();
        config.vdom.hoist_static = hoist;
        config.vdom.cache_handlers = cache;
        let output = compile_jsx(&allocator, source, lang, &config);
        assert!(
            output.has_errors(),
            "unrepresented surface must not succeed: {source}"
        );
        assert!(
            output
                .diagnostics
                .iter()
                .any(|diagnostic| diagnostic.is_error() && diagnostic.start < diagnostic.end),
            "{source}: {:?}",
            output.diagnostics
        );
        assert_eq!(output.module_code(), "");
        assert_eq!(output.components.len(), 1);
        assert_eq!(output.components[0].code(), "");
    }

    // Already accepted scalar/structural roots retain both client dialects.
    for compat in [
        vize_atelier_jsx::JsxCompatMode::Native,
        vize_atelier_jsx::JsxCompatMode::Babel,
    ] {
        for source in [
            "const App = () => <p>{value}</p>;",
            "const App = () => <ul>{items.map(item => <li v-once>{item.name}</li>)}</ul>;",
        ] {
            let allocator = Allocator::new();
            let config = JsxCompileConfig {
                compat,
                ..Default::default()
            };
            let output = compile_jsx(&allocator, source, JsxLang::Jsx, &config);
            assert!(!output.has_errors(), "{source}: {:?}", output.diagnostics);
            assert!(!output.module_code().is_empty());
            assert!(
                output
                    .components
                    .iter()
                    .all(|component| !component.code().is_empty())
            );
        }
    }

    // A disjoint valid root keeps its per-component packet. The invalid root
    // still prevents publishing an executable module containing residual JSX.
    let allocator = Allocator::new();
    let source = "const Good = () => <p>{value}</p>; const Bad = () => <ul>{items.map((item, index, all) => <li v-once>{all.length}</li>)}</ul>;";
    let output = compile_jsx(
        &allocator,
        source,
        JsxLang::Jsx,
        &JsxCompileConfig::default(),
    );
    assert!(output.has_errors());
    assert_eq!(output.module_code(), "");
    assert!(!output.components[0].code().is_empty());
    assert!(
        output
            .components
            .iter()
            .any(|component| component.code().is_empty())
    );
}
