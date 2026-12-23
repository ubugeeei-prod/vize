//! Importers share one file list per package copy. After every edit the list a
//! warm project uses must equal the one a fresh project builds.

use std::fs;
use std::path::{Path, PathBuf};

use super::{
    VirtualProject, assert_alias_custody, assert_warm_matches_cold, begin_warm, fixture, load,
    refresh,
};

struct Workspace {
    _temp: tempfile::TempDir,
    root: PathBuf,
    project: VirtualProject,
}

/// `@x/a` and `@x/b` both import `@x/c`, each through its own pnpm link.
fn shared_package() -> Workspace {
    let temp = fixture(true);
    let root = temp.path().canonicalize().unwrap();
    let link = root.join("packages/a/node_modules/@x/c");
    std::os::unix::fs::symlink("../../../c", link).unwrap();
    fs::write(
        root.join("packages/a/src/index.ts"),
        "export * from '@x/b';\nexport { Btn as Direct } from '@x/c';\n",
    )
    .unwrap();
    let mut project = load(&root);
    assert_alias_custody(&project);
    begin_warm(&mut project);
    Workspace {
        _temp: temp,
        root,
        project,
    }
}

impl Workspace {
    fn write(&self, relative: &str, content: &str) -> PathBuf {
        let path = self.root.join(relative);
        fs::write(&path, content).unwrap();
        path
    }

    /// Publish edits as a persistent session does, then compare with a fresh
    /// project over the same tree.
    fn settle(&mut self, changed: &Path) {
        refresh(&mut self.project, changed);
        for _ in 0..4 {
            self.project.register_reachable_dependencies().unwrap();
            let importers = self.project.registered_original_paths_sorted();
            self.project
                .reconcile_package_routes_for_importers(&importers);
            self.project.register_package_route_targets().unwrap();
        }
        self.project.finalize_package_routes().unwrap();
        self.project.materialize_incremental_delta().unwrap();
        assert_warm_matches_cold(&mut self.project, &self.root);
        begin_warm(&mut self.project);
    }

    fn shadows_of(&self, name: &str) -> usize {
        self.project
            .package_shadow_files
            .keys()
            .filter(|path| path.file_name().is_some_and(|file| file == name))
            .count()
    }
}

#[test]
fn a_file_added_to_a_shared_package_reaches_every_importer() {
    let mut workspace = shared_package();
    let before = workspace.shadows_of("Btn.vue.ts");
    workspace.write(
        "packages/c/src/Extra.vue",
        "<template><i>extra</i></template>\n",
    );
    let util = workspace.write(
        "packages/c/src/util.ts",
        "export { default as Btn } from './Btn.vue';\nexport { default as Extra } from './Extra.vue';\n",
    );
    workspace.project.register_path(&util).unwrap();
    workspace.settle(&util);
    assert_eq!(workspace.shadows_of("Extra.vue.ts"), before);
}

#[test]
fn a_file_deleted_from_a_shared_package_leaves_every_importer() {
    let mut workspace = shared_package();
    workspace.write("packages/c/src/Kept.vue", "<template><s /></template>\n");
    let util = workspace.write(
        "packages/c/src/util.ts",
        "export { default as Btn } from './Kept.vue';\n",
    );
    let button = workspace.root.join("packages/c/src/Btn.vue");
    fs::remove_file(&button).unwrap();
    workspace.project.remove_registered_source(&button);
    workspace.project.register_path(&util).unwrap();
    workspace.settle(&util);
    assert_eq!(workspace.shadows_of("Btn.vue.ts"), 0);
    assert_ne!(workspace.shadows_of("Kept.vue.ts"), 0);
}

#[test]
fn a_file_renamed_in_a_shared_package_moves_for_every_importer() {
    let mut workspace = shared_package();
    let before = workspace.shadows_of("Btn.vue.ts");
    let button = workspace.root.join("packages/c/src/Btn.vue");
    fs::rename(&button, button.with_file_name("Button.vue")).unwrap();
    let util = workspace.write(
        "packages/c/src/util.ts",
        "export { default as Btn } from './Button.vue';\n",
    );
    workspace.project.remove_registered_source(&button);
    workspace.project.register_path(&util).unwrap();
    workspace.settle(&util);
    assert_eq!(workspace.shadows_of("Btn.vue.ts"), 0);
    assert_eq!(workspace.shadows_of("Button.vue.ts"), before);
}

#[test]
fn a_changed_export_target_replaces_the_shared_probes() {
    let mut workspace = shared_package();
    let entry = workspace.write(
        "packages/c/src/public.ts",
        "export { default as Btn } from './Btn.vue';\n",
    );
    let old = workspace.root.join("packages/c/src/index.ts");
    let manifest = workspace.write(
        "packages/c/package.json",
        "{\"name\":\"@x/c\",\"type\":\"module\",\"exports\":\"./src/public.ts\"}\n",
    );
    for stale in [old, workspace.root.join("packages/c/src/util.ts")] {
        workspace.project.remove_registered_source(&stale);
    }
    workspace.settle(&manifest);
    assert!(workspace.project.find_by_original(&entry).is_some());
    assert_eq!(workspace.shadows_of("util.ts"), 0);
}

#[test]
fn a_first_import_of_a_package_adds_its_shared_list() {
    let mut workspace = shared_package();
    let package = workspace.root.join("packages/d");
    fs::create_dir_all(package.join("src")).unwrap();
    workspace.write(
        "packages/d/package.json",
        "{\"name\":\"@x/d\",\"type\":\"module\",\"exports\":\"./src/index.ts\"}\n",
    );
    workspace.write(
        "packages/d/src/index.ts",
        "export { default as Card } from './Card.vue';\n",
    );
    workspace.write("packages/d/src/Card.vue", "<template><b /></template>\n");
    let link = workspace.root.join("packages/b/node_modules/@x/d");
    std::os::unix::fs::symlink("../../../d", link).unwrap();
    let importer = workspace.write(
        "packages/b/src/index.ts",
        "export * from '@x/c';\nexport { Card } from '@x/d';\n",
    );
    workspace.project.register_path(&importer).unwrap();
    workspace.settle(&importer);
    assert_ne!(workspace.shadows_of("Card.vue.ts"), 0);
}

#[test]
fn an_edit_through_a_package_link_updates_the_shared_source() {
    let mut workspace = shared_package();
    workspace.write(
        "packages/b/node_modules/@x/c/src/Extra.vue",
        "<template><u /></template>\n",
    );
    let linked = workspace.write(
        "packages/b/node_modules/@x/c/src/util.ts",
        "export { default as Btn } from './Btn.vue';\nexport { default as Extra } from './Extra.vue';\n",
    );
    let physical = linked.canonicalize().unwrap();
    workspace.project.register_path(&physical).unwrap();
    workspace.settle(&physical);
    assert_ne!(workspace.shadows_of("Extra.vue.ts"), 0);
}
