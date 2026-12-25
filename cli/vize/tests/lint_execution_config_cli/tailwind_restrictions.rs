//! Explicit project class restrictions retain complete CLI packets and never fix sources.
use super::{lint, report};
use serde_json::{Value, json};
use std::fs;

#[test]
fn original_class_restrictions_require_opt_in_preserve_allowed_classes_and_never_fix() {
    let root = tempfile::tempdir().unwrap();
    let fixture = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/_fixtures/differential/linter/tailwind-restricted-classes-14801");
    for name in ["App.vue", "vite.config.ts", "package.json"] {
        fs::copy(fixture.join(format!("{name}.txt")), root.path().join(name)).unwrap();
    }
    let app = root.path().join("App.vue");
    let config = root.path().join("vite.config.ts");
    let original = fs::read_to_string(&app).unwrap();
    let original_config = fs::read_to_string(&config).unwrap();
    let expected: Value =
        serde_json::from_slice(&fs::read(fixture.join("expected-original.json")).unwrap()).unwrap();
    let clean = json!([{ "file": "App.vue", "messages": [], "errorCount": 0, "warningCount": 0 }]);
    let output = lint(root.path(), &["App.vue"]);
    assert_eq!(output.status.code(), Some(1));
    assert_eq!(report(&output), expected);
    let fixed = lint(root.path(), &["--fix", "App.vue"]);
    assert_eq!(fixed.status.code(), Some(1));
    assert_eq!(report(&fixed), expected);
    assert_eq!(fs::read_to_string(&app).unwrap(), original);

    fs::write(&app, original.replace("text-red-500", "text-current")).unwrap();
    let repaired = lint(root.path(), &["App.vue"]);
    assert_eq!(repaired.status.code(), Some(0));
    assert_eq!(report(&repaired), clean);
    fs::write(&app, &original).unwrap();
    fs::write(&config, original_config.replace("\"error\"", "\"off\"")).unwrap();
    let disabled = lint(root.path(), &["App.vue"]);
    assert_eq!(disabled.status.code(), Some(0));
    assert_eq!(report(&disabled), clean);
    fs::write(
        &config,
        original_config.replace(
            "rules: { \"ecosystem/tailwind-no-restricted-classes\": \"error\" },",
            "rules: {},",
        ),
    )
    .unwrap();
    let options_only = lint(root.path(), &["App.vue"]);
    assert_eq!(options_only.status.code(), Some(0));
    assert_eq!(report(&options_only), clean);
    fs::write(&config, &original_config).unwrap();
    let repeated = lint(root.path(), &["App.vue"]);
    assert_eq!(repeated.status.code(), Some(1));
    assert_eq!(report(&repeated), expected);
    assert_eq!(fs::read_to_string(&app).unwrap(), original);
    assert_eq!(fs::read_to_string(&config).unwrap(), original_config);
}
