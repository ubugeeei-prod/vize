//! #14816: one project class policy covers Vue and standalone helper files.
use super::{lint, report};
use serde_json::{Value, json};
use std::{fs, path::Path};

fn check(root: &Path, phase: &str, args: &[&str], expected: &Value, status: i32) {
    let output = lint(root, args);
    let directory = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../target/differential/tailwind-restricted-helpers-14816");
    fs::create_dir_all(&directory).unwrap();
    fs::write(directory.join(format!("{phase}.stdout")), &output.stdout).unwrap();
    fs::write(directory.join(format!("{phase}.stderr")), &output.stderr).unwrap();
    assert_eq!(output.status.code(), Some(status));
    assert_eq!(output.stderr, b"");
    assert_eq!(&report(&output), expected);
}

#[test]
fn restricted_helpers_require_opt_in_and_preserve_originals_across_controls_and_repairs() {
    let root = tempfile::tempdir().unwrap();
    let fixture = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/_fixtures/differential/linter/tailwind-restricted-helpers-14816");
    for name in ["App.vue", "badge.ts", "vite.config.ts", "package.json"] {
        fs::copy(fixture.join(format!("{name}.txt")), root.path().join(name)).unwrap();
    }
    let app = root.path().join("App.vue");
    let badge = root.path().join("badge.ts");
    let config = root.path().join("vite.config.ts");
    let original_app = fs::read_to_string(&app).unwrap();
    let original_badge = fs::read_to_string(&badge).unwrap();
    let original_config = fs::read_to_string(&config).unwrap();
    let expected: Value =
        serde_json::from_slice(&fs::read(fixture.join("expected-original.json")).unwrap()).unwrap();
    let args = ["App.vue", "badge.ts"];
    check(root.path(), "original", &args, &expected, 1);
    check(root.path(), "repeat", &args, &expected, 1);
    check(
        root.path(),
        "fix",
        &["--fix", "App.vue", "badge.ts"],
        &expected,
        1,
    );
    assert_eq!(fs::read_to_string(&app).unwrap(), original_app);
    assert_eq!(fs::read_to_string(&badge).unwrap(), original_badge);
    let clean = json!([
        {"file":"App.vue","messages":[],"errorCount":0,"warningCount":0},
        {"file":"badge.ts","messages":[],"errorCount":0,"warningCount":0},
    ]);
    fs::write(&app, original_app.replace("text-red-500", "text-current")).unwrap();
    fs::write(
        &badge,
        original_badge.replace("text-red-500", "text-current"),
    )
    .unwrap();
    check(root.path(), "repaired", &args, &clean, 0);
    fs::write(&badge, "other('text-red-500'); cn('text-current');\n").unwrap();
    check(
        root.path(),
        "unconfigured-helper-and-allowed",
        &args,
        &clean,
        0,
    );
    fs::write(&app, &original_app).unwrap();
    fs::write(&badge, &original_badge).unwrap();
    fs::write(&config, original_config.replace("'error'", "'off'")).unwrap();
    check(root.path(), "disabled", &args, &clean, 0);
    let options_only = original_config.replace(
        "rules: { 'ecosystem/tailwind-no-restricted-classes': 'error' },",
        "rules: {},",
    );
    assert_ne!(options_only, original_config);
    fs::write(&config, options_only).unwrap();
    check(root.path(), "options-only", &args, &clean, 0);
    fs::write(&config, &original_config).unwrap();
    check(root.path(), "final-original", &args, &expected, 1);
    assert_eq!(fs::read_to_string(&app).unwrap(), original_app);
    assert_eq!(fs::read_to_string(&badge).unwrap(), original_badge);
    assert_eq!(fs::read_to_string(&config).unwrap(), original_config);
}
