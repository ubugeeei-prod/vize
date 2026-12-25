use std::path::{Path, PathBuf};

use super::{find_project_config, find_project_config_by};

#[test]
fn nearer_javascript_config_wins_before_ancestor_typescript_and_stops_probing() {
    let mut observed = Vec::new();
    let selected = find_project_config(
        Path::new("workspace/日本語/src"),
        Some(Path::new("workspace")),
        &["tsconfig.json", "jsconfig.json"],
        |path| {
            observed.push(path.to_path_buf());
            Ok::<_, ()>(path == Path::new("workspace/日本語/jsconfig.json"))
        },
    );
    assert_eq!(
        selected,
        Ok(Some(PathBuf::from("workspace/日本語/jsconfig.json")))
    );
    assert_eq!(
        observed,
        [
            "workspace/日本語/src/tsconfig.json",
            "workspace/日本語/src/jsconfig.json",
            "workspace/日本語/tsconfig.json",
            "workspace/日本語/jsconfig.json",
        ]
        .map(PathBuf::from)
    );
    let mut directories = Vec::new();
    let selected = find_project_config_by(
        Path::new("workspace/日本語/src"),
        Some(Path::new("workspace")),
        |directory| {
            directories.push(directory.to_path_buf());
            (directory == Path::new("workspace/日本語")).then(|| directory.join("jsconfig.json"))
        },
    );
    assert_eq!(
        selected,
        Some(PathBuf::from("workspace/日本語/jsconfig.json"))
    );
    assert_eq!(
        directories,
        ["workspace/日本語/src", "workspace/日本語"].map(PathBuf::from)
    );
}

#[test]
fn typescript_only_hosts_never_probe_javascript_config() {
    let mut observed = Vec::new();
    assert_eq!(
        find_project_config(
            Path::new("workspace/src"),
            Some(Path::new("workspace")),
            &["tsconfig.json"],
            |path| {
                observed.push(path.to_path_buf());
                Ok::<_, ()>(path == Path::new("workspace/tsconfig.json"))
            },
        ),
        Ok(Some(PathBuf::from("workspace/tsconfig.json")))
    );
    assert_eq!(
        observed,
        ["workspace/src/tsconfig.json", "workspace/tsconfig.json"].map(PathBuf::from)
    );
}

#[test]
fn host_error_stops_before_other_names_or_ancestors_and_is_returned_unchanged() {
    let error = (PathBuf::from("workspace/src/tsconfig.json"), 13);
    let mut observed = Vec::new();
    assert_eq!(
        find_project_config(
            Path::new("workspace/src"),
            None,
            &["tsconfig.json", "jsconfig.json"],
            |path| {
                observed.push(path.to_path_buf());
                Err::<bool, _>(&error)
            },
        ),
        Err(&error)
    );
    assert_eq!(observed, [PathBuf::from("workspace/src/tsconfig.json")]);
}

#[test]
fn boundary_includes_its_directory_without_probing_outside_or_normalizing_paths() {
    for (directory, expected) in [
        (
            "workspace/src",
            vec!["workspace/src/tsconfig.json", "workspace/tsconfig.json"],
        ),
        ("workspace", vec!["workspace/tsconfig.json"]),
        ("workspace-other/src", vec![]),
        ("outside/../workspace/src", vec![]),
    ] {
        let mut observed = Vec::new();
        assert_eq!(
            find_project_config(
                Path::new(directory),
                Some(Path::new("workspace")),
                &["tsconfig.json"],
                |path| {
                    observed.push(path.to_path_buf());
                    Ok::<_, ()>(false)
                },
            ),
            Ok(None)
        );
        let expected: Vec<_> = expected.into_iter().map(PathBuf::from).collect();
        assert_eq!(observed, expected);
        let mut directories = Vec::new();
        assert_eq!(
            find_project_config_by(
                Path::new(directory),
                Some(Path::new("workspace")),
                |directory| {
                    directories.push(directory.to_path_buf());
                    None
                },
            ),
            None
        );
        assert_eq!(
            directories,
            expected
                .iter()
                .map(|path| path.parent().unwrap().to_path_buf())
                .collect::<Vec<_>>()
        );
    }
}
