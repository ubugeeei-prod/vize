//! Importers of a workspace package share its one generated folder through
//! links, as TypeScript resolves the installed links.

use std::{
    fs,
    path::{Path, PathBuf},
};

use vize_carton::path::canonicalize_non_verbatim as canonical;

use super::VirtualProject;
use super::routes_support::{SOURCES, copy_tree, fixture, link_directory, load, prepare};

fn linking(root: &Path) -> VirtualProject {
    let mut project = VirtualProject::new(root).unwrap();
    project.link_workspace_packages();
    project
}

fn load_linked(root: &Path) -> VirtualProject {
    prepare(linking(root), &root.join(SOURCES[0]))
}

fn is_link(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|metadata| metadata.file_type().is_symlink())
}

/// Every regular file below `root`, without following any link.
fn files_below(root: &Path) -> Vec<(PathBuf, Vec<u8>)> {
    let mut files = Vec::new();
    let mut pending = vec![root.to_path_buf()];
    while let Some(dir) = pending.pop() {
        for entry in fs::read_dir(dir).unwrap() {
            let entry = entry.unwrap();
            let kind = entry.file_type().unwrap();
            if kind.is_dir() {
                pending.push(entry.path());
            } else if kind.is_file() {
                files.push((entry.path(), fs::read(entry.path()).unwrap()));
            }
        }
    }
    files.sort();
    files
}

/// Authored sources, without the cache the project generates among them.
fn authored(root: &Path) -> Vec<(PathBuf, Vec<u8>)> {
    files_below(&root.join("packages"))
}

fn generated_copies(project: &VirtualProject, name: &str) -> Vec<PathBuf> {
    files_below(project.virtual_root())
        .into_iter()
        .map(|(path, _)| path)
        .filter(|path| path.file_name().is_some_and(|file| file == name))
        .map(|path| path.strip_prefix(project.virtual_root()).unwrap().into())
        .collect()
}

fn package_links(project: &VirtualProject) -> Vec<PathBuf> {
    let mut links = project
        .workspace_alias_links()
        .into_iter()
        .map(|link| link.virtual_dir)
        .collect::<Vec<_>>();
    links.sort();
    links
}

fn assert_linked(project: &VirtualProject) {
    assert_eq!(
        generated_copies(project, "Btn.vue.ts"),
        [PathBuf::from("packages/c/src/Btn.vue.ts")]
    );
    let links = package_links(project);
    assert_ne!(links.len(), 0);
    let packages = project.virtual_root().join("packages");
    for link in links {
        assert!(is_link(&link), "{link:?} must be a link");
        let target = canonical(&link);
        assert_eq!(target.parent(), Some(canonical(&packages).as_path()));
    }
}

fn assert_copied(project: &VirtualProject) {
    let copies = generated_copies(project, "Btn.vue.ts");
    assert!(copies.len() > 1, "expected a copy per scope: {copies:?}");
}

/// `packages/c` also imports `@x/a`, so the packages form a cycle.
fn close_the_cycle(root: &Path) {
    link_directory("../../../a", &root.join("packages/c/node_modules/@x/a"));
    fs::write(
        root.join("packages/c/src/index.ts"),
        "export * from './util';\nexport type { Btn as Again } from '@x/a';\n",
    )
    .unwrap();
}

#[test]
fn importers_reach_one_generated_folder() {
    let temp = fixture(true);
    let root = canonical(temp.path());
    let before = authored(&root);
    let project = load_linked(&root);
    assert_linked(&project);
    assert_eq!(authored(&root), before);
}

#[test]
fn a_package_installed_for_itself_reaches_its_own_generated_folder() {
    let temp = fixture(true);
    let root = canonical(temp.path());
    let project = load_linked(&root);
    let folder = project.virtual_root().join("packages/c");
    let install = folder.join("node_modules/@x/c");
    assert!(is_link(&install));
    assert_eq!(canonical(&install), canonical(&folder));

    let temp = fixture(true);
    let root = canonical(temp.path());
    crate::batch::materialize_fs::remove_path(&root.join("node_modules/@x/c")).unwrap();
    let project = load_linked(&root);
    let install = project.virtual_root().join("packages/c/node_modules/@x/c");
    assert!(!install.exists(), "tsc finds no install of that name");
}

#[test]
fn a_package_cycle_ends_at_the_same_folders() {
    let temp = fixture(true);
    let root = canonical(temp.path());
    close_the_cycle(&root);
    let before = authored(&root);
    let project = load_linked(&root);
    assert_linked(&project);
    let again = project
        .virtual_root()
        .join("packages/c/src/node_modules/@x/a/src/index.ts");
    assert!(again.is_file());
    project.materialize().unwrap();
    assert_linked(&project);
    assert_eq!(authored(&root), before);
}

#[test]
fn preserved_symlinks_keep_one_copy_per_importer() {
    let temp = fixture(true);
    let root = canonical(temp.path());
    fs::write(
        root.join("tsconfig.json"),
        r#"{"compilerOptions":{"moduleResolution":"Bundler","preserveSymlinks":true}}"#,
    )
    .unwrap();
    assert_copied(&load_linked(&root));
}

#[test]
fn a_file_system_without_links_gets_copies() {
    let temp = fixture(true);
    let root = canonical(temp.path());
    let mut project = linking(&root);
    project.package_placement.deny_links();
    assert_copied(&prepare(project, &root.join(SOURCES[0])));
}

#[test]
fn the_link_probe_leaves_nothing_behind() {
    let temp = tempfile::tempdir().unwrap();
    assert!(crate::batch::runtime_deps::can_link_directories_below(
        temp.path()
    ));
    assert_eq!(fs::read_dir(temp.path()).unwrap().count(), 0);
}

#[test]
fn an_injected_copy_stays_separate_from_the_workspace_package() {
    let temp = fixture(true);
    let root = canonical(temp.path());
    // pnpm's injected install is a real folder with its own identity.
    let injected = root.join("packages/b/node_modules/@x/c");
    crate::batch::materialize_fs::remove_path(&injected).unwrap();
    copy_tree(&root.join("packages/c"), &injected);
    fs::write(
        injected.join("src/Btn.vue"),
        "<template><b>injected</b></template>\n",
    )
    .unwrap();
    let before = authored(&root);
    let project = load_linked(&root);
    let folder = project
        .virtual_root()
        .join("packages/b/src/index.ts")
        .parent()
        .unwrap()
        .to_path_buf();
    let resolved = folder
        .ancestors()
        .map(|dir| dir.join("node_modules/@x/c"))
        .find(|dir| dir.join("package.json").is_file())
        .unwrap();
    assert_ne!(
        canonical(&resolved),
        canonical(&project.virtual_root().join("packages/c"))
    );
    assert_eq!(authored(&root), before);
}

#[test]
fn a_kept_cache_moves_from_copies_to_links_and_back() {
    let temp = fixture(true);
    let root = canonical(temp.path());
    close_the_cycle(&root);
    let before = authored(&root);
    let copied = load(&root);
    assert_copied(&copied);
    let copies = files_below(copied.virtual_root());

    let linked = load_linked(&root);
    assert_linked(&linked);
    let shared = files_below(&linked.virtual_root().join("packages/c/src"));

    let back = load(&root);
    assert_copied(&back);
    assert_eq!(files_below(back.virtual_root()), copies);
    assert_eq!(authored(&root), before);

    let again = load_linked(&root);
    assert_eq!(
        files_below(&again.virtual_root().join("packages/c/src")),
        shared
    );
    assert_eq!(authored(&root), before);
}

#[test]
fn removing_the_last_import_removes_links_and_never_what_they_reach() {
    let temp = fixture(true);
    let root = canonical(temp.path());
    close_the_cycle(&root);
    let linked = load_linked(&root);
    let links = package_links(&linked);
    assert_linked(&linked);
    let kept = linked.virtual_root().join("packages/c/src/Btn.vue.ts");
    let bytes = fs::read(&kept).unwrap();

    // A link someone else left in the cache may point at authored files.
    let stray = linked.virtual_root().join("packages/c/stray");
    link_directory(root.join("packages/c").to_str().unwrap(), &stray);
    let authored_files = authored(&root);

    fs::write(root.join(SOURCES[0]), "export {};\n").unwrap();
    let mut project = linking(&root);
    project
        .register_path(&root.join("packages/c/src/Btn.vue"))
        .unwrap();
    let project = prepare(project, &root.join(SOURCES[0]));
    assert!(package_links(&project).is_empty());
    for link in links {
        // The plain install may take the slot; it leads to an authored package.
        if is_link(&link) {
            assert_eq!(
                canonical(&link).parent(),
                Some(canonical(&root.join("packages")).as_path()),
                "{link:?} still leads to a generated folder"
            );
        }
    }
    assert!(!is_link(&stray));
    assert_eq!(fs::read(&kept).unwrap(), bytes);
    let mut expected = authored_files;
    for (path, content) in &mut expected {
        if *path == root.join(SOURCES[0]) {
            *content = b"export {};\n".to_vec();
        }
    }
    assert_eq!(authored(&root), expected);
}
