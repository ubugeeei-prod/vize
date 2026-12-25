//! A broken inherited config is named the same way wherever it is read.

use super::CompilerConfigurationSnapshot;
use crate::{CorsaError, snapshot_tsconfig_compiler_options};

#[test]
fn malformed_inherited_file_is_named_by_both_admitted_and_live_compiler_consumers() {
    let directory = tempfile::tempdir().unwrap();
    let root = vize_carton::path::canonicalize_non_verbatim(directory.path());
    let app = root.join("app");
    std::fs::create_dir(&app).unwrap();
    let config = app.join("tsconfig.json");
    let base = root.join("tsconfig.base.json");
    let source =
        r#"{"extends":"../tsconfig.base.json","compilerOptions":{"strictNullChecks":false}}"#;
    std::fs::write(&config, source).unwrap();
    std::fs::write(&base, "{invalid").unwrap();
    let expected = vize_carton::cstr!(
        "Configuration error: cannot parse tsconfig {}: JSON parse error: key must be a string at line 1 column 2",
        base.display()
    );
    let attempt = CompilerConfigurationSnapshot::capture_attempt(&app, Some(&config));
    let expected_dependencies = vec![config.clone(), base.clone()];
    assert_eq!(attempt.dependencies, expected_dependencies);
    for error in [
        attempt.outcome.err().unwrap(),
        snapshot_tsconfig_compiler_options(&app, &config).unwrap_err(),
    ] {
        assert!(matches!(error, CorsaError::Configuration(_)));
        assert_eq!(vize_carton::cstr!("{error}"), expected);
    }
    std::fs::write(
        &base,
        "{/* inherited */ \"compilerOptions\": {\"strict\": true,},}\n",
    )
    .unwrap();
    let admitted = CompilerConfigurationSnapshot::capture(&app, Some(&config)).unwrap();
    assert_eq!(admitted.dependencies(), expected_dependencies);
    assert_eq!(
        snapshot_tsconfig_compiler_options(&app, &config).unwrap(),
        serde_json::json!({"strict":true,"strictNullChecks":false})
            .as_object()
            .unwrap()
            .clone()
    );
    assert_eq!(std::fs::read_to_string(&config).unwrap(), source);
}
