//! JSX values retain child semantics next to text and in rendered slots.
#![expect(
    clippy::expect_used,
    clippy::disallowed_macros,
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "integration packets execute the independent mounted Babel oracle"
)]

use serde_json::{Value, json};
use std::{path::Path, process::Command};
use vize_compiler_jsx::{JsxCompatMode, JsxCompileConfig, JsxLang, compile_jsx};
use vize_shared_lib::Allocator;

#[test]
fn mixed_children_and_slot_returns_match_babel_for_every_value_and_update() {
    let original: Value = serde_json::from_str(include_str!(
        "../../../tests/_fixtures/differential/compiler/jsx-child-values-6890/original.json"
    ))
    .expect("immutable original value matrix");
    let mut cases = Vec::new();
    let slot_host = "const B = Vue.defineComponent({setup(_, {slots}) { return () => Vue.h('main', null, slots.default?.()); }});";
    for (body, prefix, tail, slot) in [
        ("<main>hi {state.value}!</main>", "hi ", "!", false),
        (
            "<><main>hi {state.value}!</main><aside>tail</aside></>",
            "hi ",
            "!tail",
            false,
        ),
        ("<main>hi {(0, state.value)}!</main>", "hi ", "!", false),
        ("<B>{() => state.value}</B>", "", "", true),
        ("<B>{{default: () => state.value}}</B>", "", "", true),
        ("<B v-slots={{default: () => state.value}} />", "", "", true),
    ] {
        let source = format!(
            "{}const App = () => {body};",
            if slot { slot_host } else { "" }
        );
        for compat in [JsxCompatMode::Native, JsxCompatMode::Babel] {
            for mapped in [false, true] {
                let arena = Allocator::new();
                let mut config = JsxCompileConfig {
                    compat,
                    ..Default::default()
                };
                config.vdom.source_map = mapped;
                let output = compile_jsx(&arena, &source, JsxLang::Jsx, &config);
                assert!(output.diagnostics.is_empty(), "{:?}", output.diagnostics);
                assert_eq!(output.source_map().is_some(), mapped);
                cases.push(json!({
                    "source": source,
                    "code": output.module_code(),
                    "functionName": "App",
                    "prefix": prefix,
                    "tail": tail,
                    "compat": format!("{compat:?}"),
                    "mapped": mapped,
                }));
            }
        }
    }
    let directory =
        std::env::temp_dir().join(format!("vize-mixed-children-{}", std::process::id()));
    std::fs::create_dir_all(&directory).expect("capture directory");
    let input = directory.join("modules.json");
    let trace = directory.join("trace.json");
    std::fs::write(
        &input,
        serde_json::to_vec_pretty(&json!({"original":original,"cases":cases}))
            .expect("full packets"),
    )
    .expect("capture before execution");
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let result = Command::new("node")
        .arg(root.join("tests/tooling/jsx-vapor-oracle/vdom-child-values.ts"))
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
    assert_eq!(receipt["phasesPerRoute"], 10);
}
