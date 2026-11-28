use super::CapturedProject;
use std::path::{Path, PathBuf};
use vize_atelier_sfc::script::SfcTypeProject;
use vize_canon::{TsconfigOwnershipSnapshot, TsconfigSourceKind};
use vize_l0::cstr;

fn physical_root(temporary: &tempfile::TempDir) -> PathBuf {
    super::plain_windows_path_buf(temporary.path().canonicalize().expect("physical project"))
}

fn write(root: &Path, file: &str, source: &str) {
    let file = root.join(file);
    std::fs::create_dir_all(file.parent().expect("fixture parent")).expect("fixture directory");
    std::fs::write(file, source).expect("fixture source");
}

#[test]
fn one_project_matches_the_full_selector_for_every_membership_result() {
    let temporary = tempfile::tempdir().expect("project");
    let root = physical_root(&temporary);
    write(
        &root,
        "tsconfig.json",
        r#"{"include":["src/**/*.ts"],"exclude":["src/excluded/**"]}"#,
    );
    write(&root, "src/owned.ts", "export {};");
    write(&root, "src/excluded/ignored.ts", "export {};");
    let config = root.join("tsconfig.json");
    let reference = TsconfigOwnershipSnapshot::capture(&config).expect("ownership snapshot");
    assert_eq!(reference.project_paths().len(), 1);
    let captured = CapturedProject::get(&config).expect("captured project");
    let mut sources = vec![
        root.join("src/owned.ts"),
        root.join("src/excluded/ignored.ts"),
        root.join("outside.ts"),
        root.join("missing/virtual.vue"),
        root.join("src/runtime.js"),
        root.join("../outside.ts"),
        root.with_extension("sibling").join("owned.ts"),
        "relative-virtual.vue".into(),
    ];
    #[cfg(windows)]
    sources.push(PathBuf::from(
        cstr!(r"\\?\{}", root.join("src/owned.ts").display()).as_str(),
    ));
    for source in sources.drain(..) {
        for kind in [TsconfigSourceKind::Typed, TsconfigSourceKind::JavaScript] {
            let expected = reference.select(&source, kind);
            assert_eq!(
                &expected,
                reference.project_paths().first().expect("single root")
            );
            assert_eq!(captured.select(&source, kind), expected);
        }
    }
}

#[test]
fn reference_graphs_keep_the_full_membership_choice() {
    let temporary = tempfile::tempdir().expect("project");
    let root = physical_root(&temporary);
    write(
        &root,
        "tsconfig.json",
        r#"{"files":[],"include":[],"references":[{"path":"one"},{"path":"two"}]}"#,
    );
    for project in ["one", "two"] {
        write(
            &root,
            &cstr!("{project}/tsconfig.json"),
            r#"{"include":["**/*.ts"]}"#,
        );
        write(&root, &cstr!("{project}/owned.ts"), "export {};");
    }
    let config = root.join("tsconfig.json");
    let reference = TsconfigOwnershipSnapshot::capture(&config).expect("reference graph");
    assert_eq!(reference.project_paths().len(), 3);
    let captured = CapturedProject::get(&config).expect("captured graph");
    for source in [
        root.join("one/owned.ts"),
        root.join("two/owned.ts"),
        root.join("unowned.vue"),
    ] {
        let expected = reference.select(&source, TsconfigSourceKind::Typed);
        assert_eq!(
            captured.select(&source, TsconfigSourceKind::Typed),
            expected
        );
    }
    assert_eq!(
        captured.select(&root.join("one/owned.ts"), TsconfigSourceKind::Typed),
        root.join("one/tsconfig.json")
    );
    assert_eq!(
        captured.select(&root.join("two/owned.ts"), TsconfigSourceKind::Typed),
        root.join("two/tsconfig.json")
    );
}

#[cfg(unix)]
#[test]
fn remounting_source_ancestors_preserves_the_single_candidate_fallback() {
    let temporary = tempfile::tempdir().expect("project");
    let root = physical_root(&temporary);
    write(&root, "tsconfig.json", r#"{"include":["one/**/*.ts"]}"#);
    write(&root, "one/owned.ts", "export {};");
    write(&root, "two/owned.ts", "export {};");
    let config = root.join("tsconfig.json");
    let reference = TsconfigOwnershipSnapshot::capture(&config).expect("ownership snapshot");
    let captured = CapturedProject::get(&config).expect("captured project");
    let alias = root.join("source-alias");
    for project in ["one", "two", "one"] {
        if std::fs::symlink_metadata(&alias).is_ok() {
            std::fs::remove_file(&alias).expect("remove old mount");
        }
        std::os::unix::fs::symlink(root.join(project), &alias).expect("mount source directory");
        let source = alias.join("owned.ts");
        let expected = reference.select(&source, TsconfigSourceKind::Typed);
        assert_eq!(
            captured.select(&source, TsconfigSourceKind::Typed),
            expected
        );
    }
}

#[test]
fn config_loading_preserves_full_errors_defaults_and_diagnostics() {
    for (case, source) in [
        ("missing", None),
        ("malformed", Some("{")),
        ("unresolved", Some(r#"{"extends":"./absent-base.json"}"#)),
        (
            "invalid-conditions",
            Some(r#"{"compilerOptions":{"customConditions":1}}"#),
        ),
    ] {
        let temporary = tempfile::tempdir().expect("project");
        let root = physical_root(&temporary);
        let config = root.join("tsconfig.json");
        if let Some(source) = source {
            write(&root, "tsconfig.json", source);
        }
        let reference = TsconfigOwnershipSnapshot::capture(&config);
        let captured = CapturedProject::get(&config);
        match (reference, captured) {
            (Err(before), Err(after)) => {
                assert_eq!(
                    after,
                    cstr!(
                        "cannot select TypeScript project {}: {before}",
                        config.display()
                    )
                );
                assert_ne!(
                    case, "unresolved",
                    "unresolved extends remains a diagnostic"
                );
                if case == "invalid-conditions" {
                    assert!(after.contains("customConditions"));
                }
            }
            (Ok(reference), Ok(captured)) => {
                let source = root.join("missing/virtual.vue");
                let expected = reference.select(&source, TsconfigSourceKind::Typed);
                let selected = captured.select(&source, TsconfigSourceKind::Typed);
                assert_eq!(selected, expected);
                // Missing roots can use defaults, and unresolved extends
                // carry diagnostics. Compare the complete old loading path
                // instead of assuming that every unsuccessful read is fatal.
                let before = reference
                    .compiler_options(&expected)
                    .map_err(|error| {
                        cstr!(
                            "cannot capture TypeScript project {}: {error}",
                            expected.display()
                        )
                    })
                    .and_then(|options| SfcTypeProject::from_flattened(&expected, options));
                match (before, captured.project(&selected)) {
                    (Ok(before), Ok(after)) => {
                        assert_eq!(after.cache_revision(), before.cache_revision());
                        assert_eq!(
                            after.configuration_diagnostics(),
                            before.configuration_diagnostics()
                        );
                        assert_ne!(case, "invalid-conditions", "invalid options remain fatal");
                        if case == "unresolved" {
                            assert!(
                                after
                                    .configuration_diagnostics()
                                    .iter()
                                    .any(|message| message.contains("absent-base.json"))
                            );
                        }
                    }
                    (Err(before), Err(after)) => {
                        assert_eq!(after, before);
                        assert_ne!(
                            case, "unresolved",
                            "unresolved extends remains a diagnostic"
                        );
                        if case == "invalid-conditions" {
                            assert!(after.contains("customConditions"));
                        }
                    }
                    _ => panic!("loaded options and all diagnostics must remain equivalent"),
                }
            }
            _ => panic!("capture success and failure must remain equivalent"),
        }
    }
}
