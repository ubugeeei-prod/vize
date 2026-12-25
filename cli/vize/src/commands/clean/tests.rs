use super::{
    CleanArgs, CleanScope, force_vize_artifact_paths, managed_vize_artifact_paths,
    node_modules_vize_artifact_paths, node_modules_vize_dir, project_vize_artifact_paths,
    project_vize_dir, run,
};
use std::path::Path;

#[cfg(target_os = "linux")]
mod parallel;

#[test]
fn scoped_vize_artifact_dirs_can_target_each_root() {
    assert_eq!(
        project_vize_dir(Path::new("/project")),
        Path::new("/project").join(".vize")
    );
    assert_eq!(
        node_modules_vize_dir(Path::new("/project")),
        Path::new("/project").join("node_modules").join(".vize")
    );
}

#[test]
fn managed_artifact_paths_are_lifecycle_owned_entries() {
    let root = Path::new("/project");
    let legacy = vize_typechecker::legacy_project_virtual_roots(root);
    assert_eq!(
        project_vize_artifact_paths(root),
        vec![
            root.join(".vize/patina"),
            root.join(".vize/reports"),
            root.join(".vize/snapshots"),
            root.join(".vize/tokens"),
            vize_typechecker::project_virtual_root(root),
            vize_typechecker::persistent_batch_storage_root(root),
            vize_typechecker::project_virtual_access_path(root),
            vize_typechecker::project_virtual_lock_paths(root)[0].clone(),
            vize_typechecker::project_virtual_lock_paths(root)[1].clone(),
            legacy[0].clone(),
            legacy[0].with_extension("lock"),
            legacy[0].with_extension("materialize.lock"),
        ]
    );
    assert_eq!(
        node_modules_vize_artifact_paths(root),
        vec![
            root.join("node_modules/.vize/check-profile"),
            root.join("node_modules/.vize/config-cache"),
            root.join("node_modules/.vize/corsa"),
            root.join("node_modules/.vize/corsa-overlay"),
            root.join("node_modules/.vize/lsp.log"),
            root.join("node_modules/.vize/oxc-dumps"),
            root.join("node_modules/.vize/oxlint-plugin-vize"),
            root.join("node_modules/.vize/patina"),
            root.join("node_modules/.vize/vize.config.schema.json"),
            root.join("node_modules/.vize/vize.sock"),
        ]
    );
    assert_eq!(
        managed_vize_artifact_paths(root, CleanScope::All).len(),
        project_vize_artifact_paths(root).len() + node_modules_vize_artifact_paths(root).len()
    );
}

#[test]
fn clean_removes_managed_project_and_node_modules_vize_artifacts() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let project_artifact = root.join(".vize/patina/session-1-0");
    let node_modules_artifact = vize_typechecker::project_virtual_root(root);
    let legacy_artifact = &vize_typechecker::legacy_project_virtual_roots(root)[0];
    std::fs::create_dir_all(&project_artifact).unwrap();
    std::fs::create_dir_all(&node_modules_artifact).unwrap();
    std::fs::write(vize_typechecker::project_virtual_access_path(root), "").unwrap();
    std::fs::create_dir_all(legacy_artifact).unwrap();
    std::fs::write(legacy_artifact.join("old.vue.ts"), "old").unwrap();
    for lock_path in vize_typechecker::project_virtual_lock_paths(root) {
        std::fs::write(lock_path, "").unwrap();
    }
    std::fs::create_dir_all(root.join("node_modules/.vize")).unwrap();
    std::fs::write(root.join("node_modules/.vize/lsp.log"), "").unwrap();
    std::fs::create_dir_all(root.join("node_modules")).unwrap();
    std::fs::write(root.join("node_modules/keep.txt"), "keep").unwrap();

    run(CleanArgs {
        root: root.to_path_buf(),
        scope: CleanScope::All,
        force: false,
        dry_run: false,
        quiet: true,
    });
    assert!(!root.join(".vize").exists());
    assert!(!node_modules_artifact.exists());
    assert!(!vize_typechecker::project_virtual_access_path(root).exists());
    assert!(!root.join("node_modules/.vize").exists());
    assert!(root.join("node_modules/keep.txt").exists());
}

#[test]
fn clean_removes_only_this_worktrees_legacy_git_cache() {
    let dir = tempfile::tempdir().unwrap();
    let project = dir.path().join("linked");
    let gitdir = dir.path().join("main/.git/worktrees/linked");
    std::fs::create_dir_all(&project).unwrap();
    std::fs::create_dir_all(&gitdir).unwrap();
    std::fs::write(
        project.join(".git"),
        "gitdir: ../main/.git/worktrees/linked\n",
    )
    .unwrap();
    let legacy = vize_typechecker::legacy_project_virtual_roots(&project);
    let old_git_cache = &legacy[1];
    let foreign = old_git_cache.parent().unwrap().join("foreign-key");
    std::fs::create_dir_all(old_git_cache).unwrap();
    std::fs::create_dir_all(&foreign).unwrap();
    std::fs::write(old_git_cache.join("old.vue.ts"), "old").unwrap();
    std::fs::write(foreign.join("keep.vue.ts"), "keep").unwrap();

    run(CleanArgs {
        root: project.clone(),
        scope: CleanScope::Project,
        force: false,
        dry_run: false,
        quiet: true,
    });
    assert!(!old_git_cache.exists());
    assert!(foreign.join("keep.vue.ts").exists());
}

#[test]
fn clean_preserves_unrecognized_entries_without_force() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let managed_project_artifact = root.join(".vize/reports");
    let unknown_project_artifact = root.join(".vize/custom/keep.txt");
    let managed_node_modules_artifact = vize_typechecker::project_virtual_root(root);
    let unknown_node_modules_artifact = root.join("node_modules/.vize/custom/keep.txt");
    std::fs::create_dir_all(&managed_project_artifact).unwrap();
    std::fs::create_dir_all(unknown_project_artifact.parent().unwrap()).unwrap();
    std::fs::write(&unknown_project_artifact, "keep").unwrap();
    std::fs::create_dir_all(&managed_node_modules_artifact).unwrap();
    std::fs::create_dir_all(unknown_node_modules_artifact.parent().unwrap()).unwrap();
    std::fs::write(&unknown_node_modules_artifact, "keep").unwrap();

    run(CleanArgs {
        root: root.to_path_buf(),
        scope: CleanScope::All,
        force: false,
        dry_run: false,
        quiet: true,
    });
    assert!(!managed_project_artifact.exists());
    assert!(!managed_node_modules_artifact.exists());
    assert!(unknown_project_artifact.exists());
    assert!(unknown_node_modules_artifact.exists());
}

#[test]
fn project_clean_preserves_a_foreign_canon_namespace_without_force() {
    for scope in [CleanScope::All, CleanScope::Project] {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let current = vize_typechecker::project_virtual_root(root);
        let foreign = vize_typechecker::project_virtual_root(&root.join("foreign"));
        let private_current = vize_typechecker::persistent_batch_storage_root(root);
        let private_foreign =
            vize_typechecker::persistent_batch_storage_root(&root.join("foreign"));
        let foreign_lock = foreign.with_extension("lock");
        let foreign_windows_lock = foreign.with_extension("materialize.lock");
        std::fs::create_dir_all(&current).unwrap();
        std::fs::create_dir_all(&foreign).unwrap();
        std::fs::create_dir_all(&private_current).unwrap();
        std::fs::create_dir_all(&private_foreign).unwrap();
        std::fs::write(private_current.join("current.ts"), b"current-private").unwrap();
        std::fs::write(private_foreign.join("foreign.ts"), b"foreign-private").unwrap();
        std::fs::write(current.join("current.ts"), "current").unwrap();
        std::fs::write(foreign.join("foreign.ts"), "foreign").unwrap();
        std::fs::write(&foreign_lock, "foreign").unwrap();
        std::fs::write(&foreign_windows_lock, "foreign").unwrap();

        run(CleanArgs {
            root: root.to_path_buf(),
            scope,
            force: false,
            dry_run: false,
            quiet: true,
        });
        assert!(!current.exists(), "current key survived scope={scope:?}");
        assert!(
            !private_current.exists(),
            "private owner survived scope={scope:?}"
        );
        assert_eq!(
            std::fs::read(private_foreign.join("foreign.ts")).unwrap(),
            b"foreign-private"
        );
        std::fs::remove_dir_all(&private_foreign).unwrap();
        assert!(
            foreign.join("foreign.ts").is_file(),
            "scope={scope:?} removed state owned by another project"
        );
        assert!(
            foreign_lock.is_file(),
            "scope={scope:?} removed foreign lock"
        );
        assert!(
            foreign_windows_lock.is_file(),
            "scope={scope:?} removed foreign Windows lock"
        );
        std::fs::remove_dir_all(foreign).unwrap();
        std::fs::remove_file(foreign_lock).unwrap();
        std::fs::remove_file(foreign_windows_lock).unwrap();
    }
}

#[test]
fn force_node_modules_paths_treat_a_missing_vize_directory_as_empty() {
    let dir = tempfile::tempdir().unwrap();
    assert_eq!(
        force_vize_artifact_paths(dir.path(), CleanScope::NodeModules).unwrap(),
        Vec::<std::path::PathBuf>::new()
    );
}

#[test]
fn force_node_modules_paths_reject_a_non_directory_vize_path() {
    let dir = tempfile::tempdir().unwrap();
    let node_modules = dir.path().join("node_modules");
    std::fs::create_dir_all(&node_modules).unwrap();
    std::fs::write(node_modules.join(".vize"), "not a directory").unwrap();

    let error = force_vize_artifact_paths(dir.path(), CleanScope::NodeModules).unwrap_err();
    assert_eq!(error.kind(), std::io::ErrorKind::NotADirectory);
}

#[test]
fn force_clean_removes_selected_artifact_roots() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let unknown_project_artifact = root.join(".vize/custom/keep.txt");
    let current_canon_artifact = vize_typechecker::project_virtual_root(root).join("current.ts");
    let foreign_canon_artifact =
        vize_typechecker::project_virtual_root(&root.join("foreign")).join("foreign.ts");
    let unknown_node_modules_artifact = root.join("node_modules/.vize/custom/keep.txt");
    std::fs::create_dir_all(unknown_project_artifact.parent().unwrap()).unwrap();
    std::fs::write(&unknown_project_artifact, "keep").unwrap();
    std::fs::create_dir_all(current_canon_artifact.parent().unwrap()).unwrap();
    std::fs::write(&current_canon_artifact, "current").unwrap();
    std::fs::create_dir_all(foreign_canon_artifact.parent().unwrap()).unwrap();
    std::fs::write(&foreign_canon_artifact, "foreign").unwrap();
    std::fs::create_dir_all(unknown_node_modules_artifact.parent().unwrap()).unwrap();
    std::fs::write(&unknown_node_modules_artifact, "keep").unwrap();

    run(CleanArgs {
        root: root.to_path_buf(),
        scope: CleanScope::Project,
        force: true,
        dry_run: false,
        quiet: true,
    });
    assert!(!unknown_project_artifact.exists());
    assert!(!current_canon_artifact.exists());
    assert!(foreign_canon_artifact.exists());
    std::fs::remove_dir_all(foreign_canon_artifact.parent().unwrap()).unwrap();
    assert!(unknown_node_modules_artifact.exists());
}

#[test]
fn force_all_preserves_foreign_project_canon_entries() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let current_canon_artifact = vize_typechecker::project_virtual_root(root).join("current.ts");
    let foreign_canon_artifact =
        vize_typechecker::project_virtual_root(&root.join("foreign")).join("foreign.ts");
    let node_modules_artifact = root.join("node_modules/.vize/custom/keep.txt");
    std::fs::create_dir_all(current_canon_artifact.parent().unwrap()).unwrap();
    std::fs::write(&current_canon_artifact, "current").unwrap();
    std::fs::create_dir_all(foreign_canon_artifact.parent().unwrap()).unwrap();
    std::fs::write(&foreign_canon_artifact, "foreign").unwrap();
    std::fs::create_dir_all(node_modules_artifact.parent().unwrap()).unwrap();
    std::fs::write(&node_modules_artifact, "node-modules").unwrap();

    run(CleanArgs {
        root: root.to_path_buf(),
        scope: CleanScope::All,
        force: true,
        dry_run: false,
        quiet: true,
    });
    assert!(!current_canon_artifact.exists());
    assert!(foreign_canon_artifact.exists());
    std::fs::remove_dir_all(foreign_canon_artifact.parent().unwrap()).unwrap();
    assert!(!node_modules_artifact.exists());
}

#[test]
fn force_clean_removes_unrecognized_node_modules_entries() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let unknown_node_modules_artifact = root.join("node_modules/.vize/custom/keep.txt");
    std::fs::create_dir_all(unknown_node_modules_artifact.parent().unwrap()).unwrap();
    std::fs::write(&unknown_node_modules_artifact, "keep").unwrap();

    run(CleanArgs {
        root: root.to_path_buf(),
        scope: CleanScope::NodeModules,
        force: true,
        dry_run: false,
        quiet: true,
    });
    assert!(!unknown_node_modules_artifact.exists());
}

/// An artifact root that is a symbolic link names somebody else's directory.
#[cfg(unix)]
#[test]
fn clean_never_deletes_through_a_linked_artifact_root() {
    for force in [false, true] {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("project");
        let outside = dir.path().join("outside");
        let outside_modules = dir.path().join("outside-modules");
        std::fs::create_dir_all(&root).unwrap();
        for kept in ["patina/session", "reports", "snapshots", "tokens", "custom"] {
            std::fs::create_dir_all(outside.join(kept)).unwrap();
        }
        std::fs::write(outside.join("custom/keep.txt"), "keep").unwrap();
        std::fs::create_dir_all(outside_modules.join(".vize/patina")).unwrap();
        std::fs::write(outside_modules.join(".vize/lsp.log"), "keep").unwrap();
        std::os::unix::fs::symlink(&outside, root.join(".vize")).unwrap();
        std::os::unix::fs::symlink(&outside_modules, root.join("node_modules")).unwrap();

        run(CleanArgs {
            root: root.clone(),
            scope: CleanScope::All,
            force,
            dry_run: false,
            quiet: true,
        });

        for kept in [
            "patina/session",
            "reports",
            "snapshots",
            "tokens",
            "custom/keep.txt",
        ] {
            assert!(outside.join(kept).exists(), "force={force}: {kept}");
        }
        assert!(
            outside_modules.join(".vize/patina").exists(),
            "force={force}"
        );
        assert!(
            outside_modules.join(".vize/lsp.log").exists(),
            "force={force}"
        );
        assert!(root.join(".vize").is_symlink(), "force={force}");
        assert!(root.join("node_modules").is_symlink(), "force={force}");
    }
}

/// A link directly inside a real artifact root is removed as a link.
#[cfg(unix)]
#[test]
fn clean_unlinks_a_linked_artifact_without_following_it() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("project");
    let outside = dir.path().join("outside");
    std::fs::create_dir_all(root.join(".vize")).unwrap();
    std::fs::create_dir_all(&outside).unwrap();
    std::fs::write(outside.join("keep.txt"), "keep").unwrap();
    std::os::unix::fs::symlink(&outside, root.join(".vize/reports")).unwrap();

    run(CleanArgs {
        root: root.clone(),
        scope: CleanScope::Project,
        force: true,
        dry_run: false,
        quiet: true,
    });

    assert!(!root.join(".vize/reports").is_symlink());
    assert!(outside.join("keep.txt").exists());
}
