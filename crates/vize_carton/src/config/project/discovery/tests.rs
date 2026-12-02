use std::path::{Path, PathBuf};

use super::ProjectModel;

// Independent reference policies from 712dea29a3fae961a309eb45db7a58c673815d32:
// vize/commands/check/runner/resolve/config.rs and
// vize_canon/corsa_session_cache/lifecycle.rs. The command helper transcribes
// its two loops into one reference; this is not a byte-frozen source record.
// The session helper retains the previous loop. Keep their separate policies.
fn command_before(path: &Path, boundary: Option<&Path>) -> Option<PathBuf> {
    let mut current = if path.is_dir() {
        Some(path)
    } else {
        path.parent()
    };
    while let Some(dir) = current {
        if boundary.is_some_and(|boundary| !dir.starts_with(boundary)) {
            break;
        }
        for name in ["tsconfig.json", "jsconfig.json"] {
            let candidate = dir.join(name);
            if candidate.exists() {
                return Some(candidate);
            }
        }
        if boundary == Some(dir) {
            break;
        }
        current = dir.parent();
    }
    None
}

fn session_before(source: &Path, root: &Path) -> PathBuf {
    let mut dir = if source.is_dir() {
        Some(source)
    } else {
        source.parent()
    };
    while let Some(current) = dir {
        if current != root && !current.starts_with(root) {
            break;
        }
        let candidate = current.join("tsconfig.json");
        if candidate.is_file() {
            return candidate;
        }
        if current == root {
            break;
        }
        dir = current.parent();
    }
    root.join("tsconfig.json")
}

fn compare(root: &Path, spellings: &[PathBuf]) {
    for source in spellings {
        for boundary in [None, Some(root), Some(source.as_path())] {
            assert_eq!(
                ProjectModel::nearest_config_path(source, boundary),
                command_before(source, boundary),
                "command source {source:?}, boundary {boundary:?}",
            );
        }
        assert_eq!(
            ProjectModel::session_tsconfig_path(source, root),
            session_before(source, root),
            "session source {source:?}, root {root:?}",
        );
    }
}

#[test]
fn discovery_preserves_command_and_session_policies_across_live_topology_changes() {
    let fixture = tempfile::tempdir().unwrap();
    let root = fixture.path().join("project");
    let package = root.join("packages/app");
    let source = package.join("src/value.ts");
    std::fs::create_dir_all(source.parent().unwrap()).unwrap();
    std::fs::write(&source, "").unwrap();
    let paths = [
        source.clone(),
        package.clone(),
        package.join("src/missing.ts"),
        package.join("missing/deep/value.ts"),
        root.clone(),
        fixture.path().join("outside.ts"),
    ];
    compare(&root, &paths);

    let ancestor = fixture.path().join("tsconfig.json");
    std::fs::write(&ancestor, "{}").unwrap();
    compare(&root, &paths);
    assert_eq!(
        ProjectModel::nearest_config_path(&source, Some(&root)),
        None
    );
    assert_eq!(
        ProjectModel::session_tsconfig_path(&source, &root),
        root.join("tsconfig.json"),
    );

    let root_config = root.join("tsconfig.json");
    let jsconfig = package.join("jsconfig.json");
    let tsconfig = package.join("tsconfig.json");
    std::fs::write(&root_config, "{}").unwrap();
    std::fs::write(&jsconfig, "{}").unwrap();
    compare(&root, &paths);
    assert_eq!(
        ProjectModel::nearest_config_path(&source, Some(&root)),
        Some(jsconfig.clone()),
    );
    assert_eq!(
        ProjectModel::session_tsconfig_path(&source, &root),
        root_config,
    );

    // Commands retain the invalid selection; sessions need a real file.
    std::fs::create_dir(&tsconfig).unwrap();
    compare(&root, &paths);
    assert_eq!(
        ProjectModel::config_path_in(&package),
        Some(tsconfig.clone())
    );
    std::fs::remove_dir(&tsconfig).unwrap();
    std::fs::write(&tsconfig, "{}").unwrap();
    compare(&root, &paths);
    assert_eq!(
        ProjectModel::session_tsconfig_path(&source, &root),
        tsconfig.clone(),
    );
    std::fs::rename(&tsconfig, package.join("tsconfig.app.json")).unwrap();
    compare(&root, &paths);
    std::fs::remove_file(jsconfig).unwrap();
    compare(&root, &paths);
}

#[cfg(unix)]
#[test]
fn discovery_retains_symlink_spelling_and_observes_retargets_and_dangling_candidates() {
    use std::os::unix::fs::symlink;

    let fixture = tempfile::tempdir().unwrap();
    let physical = fixture.path().join("physical");
    let other = fixture.path().join("other");
    for root in [&physical, &other] {
        std::fs::create_dir_all(root.join("src")).unwrap();
        std::fs::write(root.join("src/value.ts"), "").unwrap();
    }
    std::fs::write(physical.join("jsconfig.json"), "{}").unwrap();
    std::fs::write(other.join("tsconfig.json"), "{}").unwrap();
    let alias = fixture.path().join("alias");
    symlink(&physical, &alias).unwrap();
    let source = alias.join("src/value.ts");
    compare(&alias, std::slice::from_ref(&source));
    assert_eq!(
        ProjectModel::nearest_config_path(&source, Some(&alias)),
        Some(alias.join("jsconfig.json")),
    );
    std::fs::remove_file(&alias).unwrap();
    symlink(&other, &alias).unwrap();
    compare(&alias, std::slice::from_ref(&source));
    assert_eq!(
        ProjectModel::session_tsconfig_path(&source, &alias),
        alias.join("tsconfig.json"),
    );
    std::fs::remove_file(other.join("tsconfig.json")).unwrap();
    symlink(other.join("missing.json"), other.join("tsconfig.json")).unwrap();
    compare(&alias, std::slice::from_ref(&source));
    assert_eq!(
        ProjectModel::nearest_config_path(&source, Some(&alias)),
        None
    );
    std::fs::write(other.join("missing.json"), "{}").unwrap();
    compare(&alias, &[source]);
}

#[cfg(unix)]
#[test]
fn discovery_preserves_non_utf8_paths_without_normalization() {
    use std::ffi::OsString;
    use std::os::unix::ffi::OsStringExt;

    let fixture = tempfile::tempdir().unwrap();
    let root = fixture
        .path()
        .join(OsString::from_vec(b"project-\xff".to_vec()));
    std::fs::create_dir_all(root.join("src")).unwrap();
    let source = root.join("src/value.ts");
    std::fs::write(&source, "").unwrap();
    std::fs::write(root.join("tsconfig.json"), "{}").unwrap();
    compare(&root, &[source]);
}
