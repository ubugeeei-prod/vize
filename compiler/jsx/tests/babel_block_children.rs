//! Raw Babel children retain complete patching and their parent's block ownership.
#![expect(
    clippy::expect_used,
    clippy::disallowed_macros,
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "integration packets execute the existing independent mounted oracle"
)]

use oxc_sourcemap::SourceMap;
use serde_json::{Value, json};
use std::{path::Path, process::Command};
use vize_compiler_jsx::{JsxCompatMode, JsxCompileConfig, JsxLang, compile_jsx};
use vize_shared_lib::Allocator;

fn position(source: &str, offset: usize) -> (u32, u32) {
    let before = source.get(..offset).expect("UTF-8 boundary");
    (
        before.bytes().filter(|byte| *byte == b'\n').count() as u32,
        before
            .rsplit('\n')
            .next()
            .expect("line")
            .encode_utf16()
            .count() as u32,
    )
}

#[test]
fn babel_raw_values_keep_block_ownership_maps_and_full_update_traces() {
    let original: Value = serde_json::from_str(include_str!(
        "../../../tests/_fixtures/differential/compiler/jsx-child-values-6890/original.json"
    ))
    .expect("immutable original value matrix");
    let mut cases = Vec::new();
    for (source, tail) in [
        (original["source"].as_str().expect("source"), ""),
        (
            "const App = () => <section><main>{state.value}</main><aside>tail</aside></section>;",
            "tail",
        ),
        (
            "const App = () => <><main>{state.value}</main><aside>tail</aside></>;",
            "tail",
        ),
    ] {
        for prefix in ["", "// 雪🌸 'quoted'\r\n"] {
            let source = format!("{prefix}{source}");
            for mapped in [false, true] {
                let arena = Allocator::new();
                let mut config = JsxCompileConfig {
                    compat: JsxCompatMode::Babel,
                    ..Default::default()
                };
                config.vdom.source_map = mapped;
                let output = compile_jsx(&arena, &source, JsxLang::Jsx, &config);
                assert!(output.diagnostics.is_empty(), "{:?}", output.diagnostics);
                let code = output.module_code();
                if mapped {
                    let map = SourceMap::from_json_string(output.source_map().expect("map"))
                        .expect("v3 map");
                    assert_eq!(
                        map.get_source_contents().collect::<Vec<_>>(),
                        [Some(source.as_str())]
                    );
                    let generated =
                        position(&code, code.rfind("state.value").expect("emitted read"));
                    let authored =
                        position(&source, source.rfind("state.value").expect("authored read"));
                    let anchors: Vec<_> = map
                        .get_source_view_tokens()
                        .map(|token| {
                            (
                                (token.get_dst_line(), token.get_dst_col()),
                                (token.get_src_line(), token.get_src_col()),
                            )
                        })
                        .filter(|(destination, _)| *destination == generated)
                        .collect();
                    assert_eq!(anchors, [(generated, authored)]);
                }
                cases.push(json!({"source":source,"code":code,"functionName":"App","tail":tail,"map":output.source_map()}));
            }
        }
    }
    let directory = std::env::var_os("VIZE_BABEL_BLOCK_CAPTURE")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| {
            std::env::temp_dir().join(format!("vize-babel-blocks-{}", std::process::id()))
        });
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
    assert_eq!(receipt["cases"], 12);
    assert_eq!(receipt["phasesPerRoute"], 10);
}
