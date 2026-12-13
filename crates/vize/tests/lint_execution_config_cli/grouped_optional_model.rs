//! Original grouped optional-chain target and its fallback/repair controls.
use super::{lint, report};
use serde_json::Value;
use std::fs;
fn check(root: &std::path::Path, name: &str, expected: &Value) -> Value {
    let output = lint(root, &["App.vue"]);
    let directory = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../target/differential/grouped-optional-model");
    fs::create_dir_all(&directory).unwrap();
    fs::write(directory.join(format!("{name}.stdout")), &output.stdout).unwrap();
    fs::write(directory.join(format!("{name}.stderr")), &output.stderr).unwrap();
    assert_eq!(
        output.status.code(),
        Some(if expected[0]["errorCount"] == 0 { 0 } else { 1 })
    );
    let packet = report(&output);
    assert_eq!(&packet, expected);
    packet
}
#[test]
fn grouped_optional_model_original_negative_and_repair_packets() {
    let root = tempfile::tempdir().unwrap();
    let fixture = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/_fixtures/differential/linter/grouped-optional-v-model-14805");
    for name in ["App.vue", "vite.config.ts", "package.json"] {
        fs::copy(fixture.join(format!("{name}.txt")), root.path().join(name)).unwrap();
    }
    let expected: Value =
        serde_json::from_slice(&fs::read(fixture.join("expected-original.json")).unwrap()).unwrap();
    let direct: Value =
        serde_json::from_slice(&fs::read(fixture.join("expected-direct.json")).unwrap()).unwrap();
    let app = root.path().join("App.vue");
    let original = fs::read_to_string(&app).unwrap();
    let packet = check(root.path(), "original", &expected);
    let empty =
        serde_json::json!([{"file":"App.vue","messages":[],"errorCount":0,"warningCount":0}]);
    fs::write(
        &app,
        original.replace("(row?.child).value", "(row?.child ?? fallback).value"),
    )
    .unwrap();
    check(root.path(), "repaired-fallback", &empty);
    fs::write(&app, original.replace("(row?.child).value", "row?.child")).unwrap();
    check(root.path(), "direct-optional", &direct);
    let expression = "(row?.child)[field]";
    fs::write(&app, original.replace("(row?.child).value", expression)).unwrap();
    let mut computed = expected.clone();
    computed[0]["messages"][0]["endColumn"] = serde_json::json!(38 + expression.len());
    check(root.path(), "computed-member", &computed);
    fs::write(&app, &original).unwrap();
    assert_eq!(check(root.path(), "final-repair", &expected), packet);
}
