use super::CapturedProject;
use std::path::{Path, PathBuf};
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
fn missing_and_malformed_configs_preserve_strict_errors() {
    for source in [None, Some("{"), Some(r#"{"extends":"./absent-base.json"}"#)] {
        let temporary = tempfile::tempdir().expect("project");
        let root = physical_root(&temporary);
        let config = root.join("tsconfig.json");
        if let Some(source) = source {
            write(&root, "tsconfig.json", source);
        }
        let reference = TsconfigOwnershipSnapshot::capture(&config);
        let captured = CapturedProject::get(&config);
        match (reference, captured) {
            (Err(before), Err(after)) => assert!(after.contains(before.to_string().as_str())),
            (Ok(reference), Ok(captured)) => {
                let source = root.join("missing/virtual.vue");
                let expected = reference.select(&source, TsconfigSourceKind::Typed);
                let selected = captured.select(&source, TsconfigSourceKind::Typed);
                assert_eq!(selected, expected);
                let before = reference
                    .compiler_options(&expected)
                    .err()
                    .expect("strict config error");
                let after = captured
                    .project(&selected)
                    .err()
                    .expect("strict config error");
                assert!(after.contains(before.to_string().as_str()));
            }
            _ => panic!("capture success and failure must remain equivalent"),
        }
    }
}
