//! CLI integration regressions for Canon's shared referenced-project owner.

use std::path::{Path, PathBuf};

use vize_carton::path::canonicalize_non_verbatim;

use super::{TsconfigInputCache, resolve_tsconfig_for_files};

fn write(root: &Path, relative: &str, content: &str) {
    let path = root.join(relative);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, content).unwrap();
}

fn owner(root: &Path, file: PathBuf) -> PathBuf {
    resolve_tsconfig_for_files(
        Some(&root.join("tsconfig.json")),
        &[file],
        false,
        &mut TsconfigInputCache::default(),
    )
    .unwrap()
}

#[test]
fn inherited_out_dir_does_not_steal_generated_project_input() {
    let root = tempfile::tempdir().unwrap();
    write(
        root.path(),
        "tsconfig.json",
        r#"{"files":[],"references":[{"path":"./app.json"},{"path":"./generated.json"}]}"#,
    );
    write(
        root.path(),
        "base.json",
        r#"{"compilerOptions":{"outDir":"dist"}}"#,
    );
    write(root.path(), "app.json", r#"{"extends":"./base.json"}"#);
    write(
        root.path(),
        "generated.json",
        r#"{"include":["dist/**/*"]}"#,
    );
    write(root.path(), "dist/App.vue", "<template />");

    assert_eq!(
        owner(root.path(), root.path().join("dist/App.vue")),
        canonicalize_non_verbatim(&root.path().join("generated.json"))
    );
}

#[test]
fn transitive_reference_leaf_owns_cli_input() {
    let root = tempfile::tempdir().unwrap();
    write(
        root.path(),
        "tsconfig.json",
        r#"{"files":[],"references":[{"path":"./workspace.json"}]}"#,
    );
    write(
        root.path(),
        "workspace.json",
        r#"{"files":[],"references":[{"path":"./app.json"}]}"#,
    );
    write(root.path(), "app.json", r#"{"include":["src/**/*"]}"#);
    write(root.path(), "src/App.vue", "<template />");

    assert_eq!(
        owner(root.path(), root.path().join("src/App.vue")),
        canonicalize_non_verbatim(&root.path().join("app.json"))
    );
}

#[test]
fn overlapping_referenced_projects_fail_closed_to_solution_shell() {
    let root = tempfile::tempdir().unwrap();
    write(
        root.path(),
        "tsconfig.json",
        r#"{"files":[],"references":[{"path":"./a.json"},{"path":"./b.json"}]}"#,
    );
    write(root.path(), "a.json", r#"{"include":["src/**/*"]}"#);
    write(root.path(), "b.json", r#"{"include":["src/**/*"]}"#);
    write(root.path(), "src/App.vue", "<template />");

    assert_eq!(
        owner(root.path(), root.path().join("src/App.vue")),
        canonicalize_non_verbatim(&root.path().join("tsconfig.json"))
    );
}

#[cfg(unix)]
#[test]
fn linked_source_uses_the_config_that_selected_its_authored_path() {
    let temp = tempfile::tempdir().unwrap();
    let root = canonicalize_non_verbatim(temp.path());
    write(
        &root,
        "tsconfig.json",
        r#"{"include":["src","globals.d.ts"],"references":[{"path":"./shared"}]}"#,
    );
    write(&root, "shared/tsconfig.json", r#"{"include":["*.ts"]}"#);
    write(&root, "shared/count.ts", "export const count = rootGlobal;");
    write(&root, "globals.d.ts", "declare const rootGlobal: number;");
    std::fs::create_dir(root.join("src")).unwrap();
    std::os::unix::fs::symlink("../shared", root.join("src/a")).unwrap();

    assert_eq!(
        owner(&root, root.join("src/a/count.ts")),
        root.join("tsconfig.json")
    );
    assert_eq!(
        owner(&root, root.join("shared/count.ts")),
        root.join("shared/tsconfig.json")
    );
}
