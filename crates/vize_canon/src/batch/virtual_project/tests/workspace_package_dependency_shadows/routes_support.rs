//! The pnpm workspace fixture and the CLI preparation its tests share.

use std::{fs, path::Path};

use super::VirtualProject;

pub(super) const SOURCES: [&str; 5] = [
    "packages/a/src/index.ts",
    "packages/b/src/index.ts",
    "packages/c/src/Btn.vue",
    "packages/c/src/index.ts",
    "packages/c/src/util.ts",
];

pub(super) fn fixture(pnpm: bool) -> tempfile::TempDir {
    let temp = tempfile::tempdir().unwrap();
    let corpus = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/fixtures/typechecker/pnpm-workspace-routes");
    copy_tree(&corpus, temp.path());
    let links: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(corpus.join("links.json")).unwrap()).unwrap();
    for group in if pnpm {
        &["root", "pnpm"][..]
    } else {
        &["root"][..]
    } {
        for (path, target) in links[group].as_object().unwrap() {
            let path = temp.path().join(path);
            link_directory(target.as_str().unwrap(), &path);
        }
    }
    temp
}

pub(super) fn copy_tree(source: &Path, target: &Path) {
    fs::create_dir_all(target).unwrap();
    for entry in fs::read_dir(source).unwrap() {
        let entry = entry.unwrap();
        let path = target.join(entry.file_name());
        if entry.file_type().unwrap().is_dir() {
            copy_tree(&entry.path(), &path);
        } else {
            fs::copy(entry.path(), path).unwrap();
        }
    }
}

pub(super) fn load(root: &Path) -> VirtualProject {
    load_entry(root, &root.join(SOURCES[0]))
}

pub(super) fn load_entry(root: &Path, entry: &Path) -> VirtualProject {
    prepare(VirtualProject::new(root).unwrap(), entry)
}

pub(super) fn prepare(mut project: VirtualProject, entry: &Path) -> VirtualProject {
    project.register_path(entry).unwrap();
    project.reconcile_package_routes_for_importers(&[entry.to_path_buf()]);
    project.register_package_route_targets().unwrap();
    // The bare local walk has no package provider. Reconcile newly reached
    // importers too, matching the CLI's complete local/package preparation.
    for round in 0..16 {
        let before = project.registered_original_paths_sorted();
        project.register_reachable_dependencies().unwrap();
        let importers = project.registered_original_paths_sorted();
        project.reconcile_package_routes_for_importers(&importers);
        project.register_package_route_targets().unwrap();
        if project.registered_original_paths_sorted() == before {
            break;
        }
        assert!(round < 15, "bounded fixture preparation must converge");
    }
    project.finalize_package_routes().unwrap();
    project.materialize().unwrap();
    project
}

/// Link `path` to the directory `target`, written relative to the link.
pub(super) fn link_directory(target: &str, path: &Path) {
    let parent = path.parent().unwrap();
    fs::create_dir_all(parent).unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(target, path).unwrap();
    // A junction needs no privilege, so this is what pnpm installs there.
    #[cfg(windows)]
    junction::create(parent.join(target), path).unwrap();
}
