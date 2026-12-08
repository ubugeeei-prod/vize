use std::path::{Path, PathBuf};

use super::{create_bare_import_bases, lexical_normalize, path_to_string};

// Fixtures live in a system temp directory so the ancestor walk cannot reach
// the repository's own `node_modules/.pnpm` hoist.
fn fixture_root() -> (tempfile::TempDir, PathBuf) {
    let temp = tempfile::tempdir().expect("temp directory should be writable");
    let root = lexical_normalize(temp.path());
    std::fs::create_dir_all(root.join("packages").join("app").join("src"))
        .expect("fixture directory should be writable");
    (temp, root)
}

fn create_hoist(root: &Path, store: &str) -> PathBuf {
    let hoist = root.join("node_modules").join(store).join("node_modules");
    std::fs::create_dir_all(&hoist).expect("hoist directory should be writable");
    hoist
}

fn bases_for(root: &Path) -> Vec<vize_carton::String> {
    let importer = root
        .join("packages")
        .join("app")
        .join("src")
        .join("App.vue");
    let importer = path_to_string(&importer);
    let root = path_to_string(root);
    create_bare_import_bases(root.as_str(), Some(importer.as_str()))
}

fn expected(root: &Path, hoists: &[&Path]) -> Vec<vize_carton::String> {
    let mut expected = vec![
        path_to_string(
            &root
                .join("packages")
                .join("app")
                .join("src")
                .join("App.vue"),
        ),
        path_to_string(&root.join("package.json")),
    ];
    expected.extend(
        hoists
            .iter()
            .map(|hoist| path_to_string(&hoist.join("package.json"))),
    );
    expected
}

#[test]
fn pnpm_hoist_base_is_found_from_workspace_importer() {
    let (_temp, root) = fixture_root();
    let pnpm = create_hoist(&root, ".pnpm");
    assert_eq!(bases_for(&root), expected(&root, &[&pnpm]));
}

#[test]
fn bun_hoist_base_is_found_from_workspace_importer() {
    let (_temp, root) = fixture_root();
    let bun = create_hoist(&root, ".bun");
    assert_eq!(bases_for(&root), expected(&root, &[&bun]));
}

#[test]
fn bun_hoist_base_follows_pnpm_in_the_same_directory() {
    let (_temp, root) = fixture_root();
    let bun = create_hoist(&root, ".bun");
    let pnpm = create_hoist(&root, ".pnpm");
    assert_eq!(bases_for(&root), expected(&root, &[&pnpm, &bun]));
}

#[test]
fn nearest_isolated_store_wins_over_ancestor_store() {
    let (_temp, root) = fixture_root();
    create_hoist(&root, ".pnpm");
    let package_bun = create_hoist(&root.join("packages").join("app"), ".bun");
    let root_pnpm = root.join("node_modules").join(".pnpm").join("node_modules");
    assert_eq!(
        bases_for(&root),
        expected(&root, &[&package_bun, &root_pnpm])
    );
}

#[test]
fn missing_isolated_stores_add_no_hoist_bases() {
    let (_temp, root) = fixture_root();
    assert_eq!(bases_for(&root), expected(&root, &[]));
}
