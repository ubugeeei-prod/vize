//! Package-manifest `extends` resolution stays observed across capture attempts.
use super::{CONFIGURATION_CHANGED_ERROR, CompilerConfigurationSnapshot, assert_observed_once};
use serde_json::json;

#[test]
fn package_manifest_retarget_rejects_byte_identical_configs_with_different_path_anchors() {
    let root = tempfile::tempdir().unwrap();
    let package = root.path().join("node_modules/policy");
    std::fs::create_dir_all(package.join("first")).unwrap();
    std::fs::create_dir_all(package.join("second")).unwrap();
    let manifest = package.join("package.json");
    std::fs::write(&manifest, r#"{"tsconfig":"first/base.json"}"#).unwrap();
    let policy = r#"{"compilerOptions":{"baseUrl":".","paths":{"@policy/*":["types/*"]}}}"#;
    for directory in ["first", "second"] {
        std::fs::write(package.join(directory).join("base.json"), policy).unwrap();
    }
    let config = root.path().join("tsconfig.json");
    std::fs::write(&config, r#"{"extends":"policy"}"#).unwrap();
    let result = CompilerConfigurationSnapshot::capture_with_observer(
        root.path(),
        Some(&config),
        false,
        || {
            std::fs::write(&manifest, r#"{"tsconfig":"second/base.json"}"#).unwrap();
        },
    );
    assert_eq!(
        vize_carton::cstr!("{}", result.err().unwrap()),
        CONFIGURATION_CHANGED_ERROR
    );
    let fresh = CompilerConfigurationSnapshot::capture(root.path(), Some(&config)).unwrap();
    assert_eq!(
        fresh.flattened.options["paths"]["@policy/*"],
        json!(["node_modules/policy/second/types/*"])
    );
    assert_observed_once(fresh.dependencies(), &manifest);
}

#[test]
#[cfg(unix)]
fn package_link_retarget_rejects_identical_config_bytes_at_a_new_real_anchor() {
    let root = tempfile::tempdir().unwrap();
    let modules = root.path().join("node_modules");
    std::fs::create_dir(&modules).unwrap();
    let policy = r#"{"compilerOptions":{"baseUrl":".","paths":{"@policy/*":["types/*"]}}}"#;
    for directory in ["first", "second"] {
        let package = root.path().join(directory);
        std::fs::create_dir(&package).unwrap();
        std::fs::write(package.join("tsconfig.json"), policy).unwrap();
    }
    let link = modules.join("policy");
    std::os::unix::fs::symlink(root.path().join("first"), &link).unwrap();
    let config = root.path().join("tsconfig.json");
    std::fs::write(&config, r#"{"extends":"policy"}"#).unwrap();
    let result = CompilerConfigurationSnapshot::capture_with_observer(
        root.path(),
        Some(&config),
        false,
        || {
            std::fs::remove_file(&link).unwrap();
            std::os::unix::fs::symlink(root.path().join("second"), &link).unwrap();
        },
    );
    assert_eq!(
        vize_carton::cstr!("{}", result.err().unwrap()),
        CONFIGURATION_CHANGED_ERROR
    );
    let fresh = CompilerConfigurationSnapshot::capture(root.path(), Some(&config)).unwrap();
    assert_eq!(
        fresh.flattened.options["paths"]["@policy/*"],
        json!(["second/types/*"])
    );
    assert_observed_once(fresh.dependencies(), &link);
}

#[cfg(unix)]
#[test]
fn failed_package_capture_retains_missing_manifest_and_symlink_ancestor() {
    let workspace = tempfile::tempdir().unwrap();
    let workspace = vize_carton::path::canonicalize_non_verbatim(workspace.path());
    let root = workspace.join("app");
    let outside = workspace.join("policy");
    let scope = root.join("node_modules/@fixture");
    std::fs::create_dir_all(&scope).unwrap();
    std::fs::create_dir_all(&outside).unwrap();
    let linked = scope.join("policy");
    std::os::unix::fs::symlink(&outside, &linked).unwrap();
    let config = root.join("tsconfig.json");
    std::fs::write(&config, r#"{"extends":"@fixture/policy"}"#).unwrap();
    let attempted = CompilerConfigurationSnapshot::capture_attempt(&root, Some(&config));
    assert_eq!(
        attempted.outcome.as_ref().unwrap().unresolved_extends()[0].specifier,
        "@fixture/policy"
    );
    assert_observed_once(&attempted.dependencies, &linked);
    assert_observed_once(&attempted.dependencies, &linked.join("package.json"));
    assert_observed_once(&attempted.dependencies, &linked.join("tsconfig.json"));
    std::fs::write(outside.join("package.json"), r#"{"tsconfig":"base.json"}"#).unwrap();
    std::fs::write(
        outside.join("base.json"),
        r#"{"compilerOptions":{"strict":true}}"#,
    )
    .unwrap();
    let repaired = CompilerConfigurationSnapshot::capture_attempt(&root, Some(&config));
    let snapshot = repaired.outcome.unwrap();
    assert_eq!(repaired.dependencies, snapshot.dependencies());
    assert_observed_once(&repaired.dependencies, &linked);
    assert_observed_once(&repaired.dependencies, &linked.join("package.json"));
    assert_observed_once(&repaired.dependencies, &outside.join("base.json"));
    assert_eq!(snapshot.flattened.options["strict"], json!(true));
}

#[test]
fn conditional_package_capture_tracks_missing_preferred_configs() {
    let temp = tempfile::tempdir().unwrap();
    let root = vize_carton::path::canonicalize_non_verbatim(temp.path());
    let config = root.join("tsconfig.json");
    let package = root.join("node_modules/policy");
    let manifest = package.join("package.json");
    let preferred = package.join("preferred/web.json");
    let active = package.join("active/web.json");
    std::fs::create_dir_all(package.join("active")).unwrap();
    std::fs::create_dir_all(package.join("preferred")).unwrap();
    std::fs::write(&manifest, include_str!(concat!(env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/tsconfig-conditional-exports-13044/package.json.txt"))).unwrap();
    let strict = r#"{"compilerOptions":{"strict":true}}"#;
    let loose = r#"{"compilerOptions":{"strict":false}}"#;
    for name in ["web.json", "loose.json", "tsconfig.json", "private.json"] {
        std::fs::write(package.join(name), loose).unwrap();
    }
    std::fs::write(&active, strict).unwrap();
    std::fs::write(package.join("strict.json"), strict).unwrap();
    let capture = || CompilerConfigurationSnapshot::capture(&root, Some(&config)).unwrap();
    std::fs::write(&config, r#"{"extends":"policy"}"#).unwrap();
    assert_eq!(capture().flattened.options["strict"], true);
    std::fs::write(&config, r#"{"extends":"policy/web"}"#).unwrap();
    let before = capture();
    assert_eq!(before.flattened.options["strict"], true);
    for path in [&manifest, &active, &preferred] {
        assert_observed_once(before.dependencies(), path);
    }
    let changed =
        CompilerConfigurationSnapshot::capture_with_observer(&root, Some(&config), false, || {
            std::fs::write(&preferred, loose).unwrap()
        });
    assert_eq!(
        vize_carton::cstr!("{}", changed.err().unwrap()),
        CONFIGURATION_CHANGED_ERROR
    );
    assert_eq!(capture().flattened.options["strict"], false);
    std::fs::remove_file(&preferred).unwrap();
    assert_eq!(capture().flattened.options["strict"], true);
    std::fs::write(&config, r#"{"extends":"policy/private"}"#).unwrap();
    let blocked = capture();
    assert_eq!(blocked.unresolved_extends().len(), 1);
    assert_eq!(blocked.unresolved_extends()[0].specifier, "policy/private");
}
