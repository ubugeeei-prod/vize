//! A sequence expression supplies its last operand's type to listener inference.
use super::{create_project_case, resolve_test_tsgo_binary, snapshot_project_diagnostics};

const APP: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/generic-emit-sequence-values/App.vue.txt"
));
const CHILD: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/generic-emit-sequence-values/Child.vue.txt"
));
const LOCAL: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/generic-emit-sequence-values/Local.vue.txt"
));
const CONFIG: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/generic-emit-sequence-values/tsconfig.json.txt"
));

#[test]
fn listener_inference_uses_the_last_sequence_operand() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let root = create_project_case(
        "listener-sequence-values",
        &[
            ("tsconfig.json", CONFIG),
            ("src/App.vue", APP),
            ("src/Child.vue", CHILD),
            ("src/Local.vue", LOCAL),
        ],
    );
    let clean = snapshot_project_diagnostics(&root).unwrap();
    assert!(clean.is_empty(), "{clean:#?}");
    std::fs::write(
        root.join("src/App.vue"),
        APP.replace("toUpperCase()", "toFixed()"),
    )
    .unwrap();
    std::fs::write(
        root.join("src/Local.vue"),
        LOCAL.replace("toUpperCase()", "toFixed()"),
    )
    .unwrap();
    let broken = snapshot_project_diagnostics(&root).unwrap();
    let anchors: Vec<_> = broken
        .iter()
        .map(|(path, code, message)| {
            (
                path.as_str(),
                *code,
                message.split(' ').next().unwrap_or_default(),
            )
        })
        .collect();
    assert_eq!(
        anchors,
        vec![
            ("src/App.vue", Some(2551), "8:55:error"),
            ("src/Local.vue", Some(2551), "6:53:error")
        ],
        "{broken:#?}"
    );
    std::fs::write(root.join("src/App.vue"), APP).unwrap();
    std::fs::write(root.join("src/Local.vue"), LOCAL).unwrap();
    let repaired = snapshot_project_diagnostics(&root).unwrap();
    let _ = std::fs::remove_dir_all(&root);
    assert!(repaired.is_empty(), "{repaired:#?}");
}
