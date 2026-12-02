//! Actual source frontend/carrier qualification against six immutable oracles.
#![expect(
    clippy::expect_used,
    clippy::disallowed_macros,
    clippy::disallowed_types,
    reason = "the integration retains complete compiler and independent runtime packets"
)]

use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{fmt::Write, path::Path, process::Command};
use vize_atelier_jsx::{DomRuntimeSource, JsxCompileConfig, JsxLang, compile_jsx_with_imports};
use vize_l0::{Allocator, String};

const GROUPS: [(&str, &str, usize, &str); 6] = [
    (
        "value",
        "component-reference-value-reference-20261203.json",
        11,
        "3e4aa4909da11811564e3f8dc344a9d1de0f2ef90f9e34e42147ab8b629dbb21",
    ),
    (
        "child",
        "component-child-policy-reference-20261203.json",
        7,
        "5f2be60fa18262d494f9cbc578e3cd0470f326351db4ef22c63effafc356f28a",
    ),
    (
        "scope",
        "component-child-policy-scope-reference-20261203.json",
        11,
        "92b54d792762dc0f946a81e5dc9322122a24fcbdc92dfccbcc94282cb21d480c",
    ),
    (
        "retained",
        "retained-slot-values-reference-20261203.json",
        3,
        "713ae3f233bb872d4feaca0bd3e8951c90018c69ed21bc7aaed7cc3d9e9263bf",
    ),
    (
        "resolved",
        "resolved-asset-runtime-reference-20261203.json",
        8,
        "e8c77b318c5d4adff25dd81d70db1a83c50b486c08a7d9e1db6bb0d08faef971",
    ),
    (
        "linebreak",
        "original-linebreak-reference-20261203.json",
        20,
        "7de1196393a2b471d44a7b9b1e3f5fd83d72ed295071234c96a42401e238d244",
    ),
];

fn hash(bytes: &[u8]) -> String {
    let mut digest = String::default();
    for byte in Sha256::digest(bytes) {
        write!(digest, "{byte:02x}").expect("hex digest");
    }
    digest
}

fn compile_route(group: &str, id: &str, source: &str, mapped: bool) -> Value {
    let allocator = Allocator::new();
    let mut config = JsxCompileConfig::default();
    config.vdom.source_map = mapped;
    let compiled = compile_jsx_with_imports(&allocator, source, JsxLang::Jsx, &config);
    let output = &compiled.output;
    json!({
        "group": group, "id": id, "source": source,
        "sourceSha256": hash(source.as_bytes()), "mapped": mapped,
        "code": output.module_code(), "map": output.source_map(),
        "diagnostics": output.diagnostics.iter().map(|diagnostic| json!({
            "message": diagnostic.message.as_str(), "start": diagnostic.start,
            "end": diagnostic.end, "error": diagnostic.is_error(),
        })).collect::<Vec<_>>(),
        "components": output.components.iter().map(|component| json!({
            "code": component.code(), "preamble": component.preamble(), "map": component.map(),
        })).collect::<Vec<_>>(),
        "domRuntimeImports": compiled.dom_runtime_imports.iter().map(|packet| json!({
            "rootIndex": packet.root_index,
            "runtime": match &packet.runtime {
                DomRuntimeSource::Module(name) => json!({"kind": "module", "name": name.as_str()}),
                DomRuntimeSource::Global(name) => json!({"kind": "global", "name": name.as_str()}),
            },
            "imports": packet.imports.iter().map(|import| json!({
                "export": import.export, "alias": import.alias.as_str(),
            })).collect::<Vec<_>>(),
            "preambleImportsLen": packet.preamble_imports_len,
        })).collect::<Vec<_>>(),
        "panic": null,
    })
}

#[test]
fn original_component_use_packets_match_actual_frontend_in_both_map_modes() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let directory = std::env::var_os("VIZE_JSX_FRONTEND_NEUTRAL_USE_CAPTURE")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| {
            std::env::temp_dir().join(format!("vize-frontend-neutral-uses-{}", std::process::id()))
        });
    std::fs::create_dir_all(&directory).expect("capture directory");
    let mut groups = Vec::new();
    let mut routes = Vec::new();
    let mut source_count = 0;
    for (group, file, count, pin) in GROUPS {
        let bytes = std::fs::read(root.join("tests/_fixtures/differential/jsx").join(file))
            .expect("pinned original packet");
        assert_eq!(hash(&bytes), pin, "{file}");
        let packet: Value = serde_json::from_slice(&bytes).expect("reference packet JSON");
        let cases = packet["cases"].as_array().expect("reference cases");
        assert_eq!(cases.len(), count, "{file}");
        groups.push(json!({"id": group, "file": file, "count": count, "sha256": pin}));
        source_count += count;
        for row in cases {
            let id = row["id"].as_str().expect("original case id");
            let source = row["source"].as_str().expect("original complete source");
            for mapped in [false, true] {
                let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    compile_route(group, id, source, mapped)
                }));
                let route = match result {
                    Ok(route) => route,
                    Err(error) => {
                        let message = error
                            .downcast_ref::<&str>()
                            .copied()
                            .or_else(|| {
                                error
                                    .downcast_ref::<std::string::String>()
                                    .map(|message| message.as_str())
                            })
                            .unwrap_or("non-string compiler panic");
                        json!({"group": group, "id": id, "source": source,
                            "sourceSha256": hash(source.as_bytes()), "mapped": mapped,
                            "code": "", "map": null, "diagnostics": [], "components": [],
                            "domRuntimeImports": [], "panic": message})
                    }
                };
                std::fs::write(
                    directory.join(format!("compile-{}.json", routes.len())),
                    serde_json::to_vec(&route).expect("raw route packet"),
                )
                .expect("capture every attempted route");
                routes.push(route);
            }
        }
    }
    assert_eq!(source_count, 60);
    assert_eq!(routes.len(), 120);
    let input = directory.join("modules.json");
    std::fs::write(
        &input,
        serde_json::to_vec(&json!({
            "schema": "vize.jsx-frontend-neutral-uses/v1", "kind": "actual-frontend",
            "groups": groups,
            "helperAliasExports": vize_l4::targets::dom::artifact::supported_dom_helper_aliases()
                .map(|(export, _)| export).collect::<Vec<_>>(),
            "routes": routes,
        }))
        .expect("complete actual frontend packet"),
    )
    .expect("capture before runtime assertions");
    let result = Command::new("node")
        .arg(root.join("tests/tooling/jsx-vapor-oracle/frontend-neutral-uses.ts"))
        .arg(&input)
        .arg(directory.join("runtime"))
        .current_dir(&root)
        .output()
        .expect("independent mounted oracle process");
    std::fs::write(directory.join("stdout.txt"), &result.stdout).expect("stdout");
    std::fs::write(directory.join("stderr.txt"), &result.stderr).expect("stderr");
    let receipt: Value =
        serde_json::from_slice(&result.stdout).expect("complete persisted verdict");
    assert_eq!(receipt["kind"], "actual-frontend");
    assert_eq!(
        receipt["actualImportFamilies"],
        json!(["resolveComponent", "Fragment", "createVNode", "isVNode"])
    );
    assert_eq!(receipt["sources"], 60);
    assert_eq!(receipt["routes"], 120);
    assert_eq!(receipt["phases"], 960);
    assert_eq!(receipt["problems"], json!([]));
    assert!(
        result.status.success(),
        "{}",
        std::string::String::from_utf8_lossy(&result.stderr)
    );
}
