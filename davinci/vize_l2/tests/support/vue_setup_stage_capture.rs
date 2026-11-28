//! Temporary, non-acceptance capture of the stage workspace's real setup observations.

use std::path::Path;

use sha2::{Digest, Sha256};

use super::vue_setup::{observe, slice};

const FILES: &[&str] = &[
    "all-layers.vue",
    "dump-view.vue",
    "output-view.vue",
    "pane-resizer.vue",
    "stage-playground.vue",
    "stage-rail.vue",
    "surface-view.vue",
    "trace-links.vue",
    "workbench-layers-styles.vue",
    "workbench-styles.vue",
];

#[test]
fn capture_actual_stage_workspace_setup_observations() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let mut admitted = 0;
    for file in FILES {
        let path = std::path::PathBuf::from("playground/src/features/stages").join(file);
        let source = std::fs::read_to_string(root.join(&path)).expect("exact stage source");
        let mut sha256 = vize_l0::String::default();
        for byte in Sha256::digest(source.as_bytes()) {
            use std::fmt::Write;
            write!(&mut sha256, "{byte:02x}").expect("digest hex");
        }
        let Some((content, base, Ok(facts))) = observe(&source) else {
            eprintln!(
                "stage-setup-observation: {}",
                serde_json::json!({
                    "path":path,"sha256":sha256.as_str(),"admitted":false
                })
            );
            continue;
        };
        admitted += 1;
        let oracle = vize_croquis::script_parser::parse_script_setup(&content);
        let bindings: Vec<_> = facts
            .bindings()
            .iter()
            .map(|binding| {
                let name = slice(&content, base, binding.name).expect("actual binding name");
                let expected = oracle.bindings.get(&name).and_then(crate::croquis_kind);
                let native = if facts.props_destructure().and_then(|props| props.rest)
                    == Some(binding.name)
                {
                    vize_l2::framework::vue::SetupBindingKind::Props
                } else {
                    crate::croquis_view(binding.kind)
                };
                let reactive = oracle
                    .reactivity
                    .sources()
                    .iter()
                    .rev()
                    .find(|source| source.name == name)
                    .map(|source| source.kind);
                serde_json::json!({
                    "name":name.as_str(),"native":vize_l0::cstr!("{:?}",Some(native)).as_str(),
                    "oracle":vize_l0::cstr!("{expected:?}").as_str(),
                    "nativeReactive":vize_l0::cstr!("{:?}",binding.source).as_str(),
                    "oracleReactive":vize_l0::cstr!("{reactive:?}").as_str()
                })
            })
            .collect();
        eprintln!(
            "stage-setup-observation: {}",
            serde_json::json!({
                "path":path,"sha256":sha256.as_str(),"admitted":true,"bindings":bindings
            })
        );
    }
    assert!(
        admitted > 0,
        "the capture must execute the real setup observer"
    );
}
