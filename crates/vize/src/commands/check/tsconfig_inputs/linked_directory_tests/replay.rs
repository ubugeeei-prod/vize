use std::fs;
use std::os::unix::fs::symlink;

use super::selected;

#[test]
fn replay_discovers_links_in_explicit_hidden_directories() {
    let temp = tempfile::tempdir().unwrap();
    let workspace = temp.path().canonicalize().unwrap();
    let root = workspace.join("project");
    fs::create_dir_all(root.join(".storybook/z")).unwrap();
    fs::write(root.join(".storybook/z/count.ts"), "export {};").unwrap();
    symlink("z", root.join(".storybook/a")).unwrap();
    symlink("project/.storybook/z", workspace.join("b")).unwrap();
    let config = r#"{"include":[".storybook/**/*.ts","../*","../b/**/*.ts"],"exclude":[".storybook/a/count.ts",".storybook/z/**"]}"#;
    assert!(selected(&root, config).is_empty());
}

#[test]
fn linked_alias_excludes_generated_declarations_but_keeps_authored_sources() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    fs::create_dir_all(root.join("types/codegen")).unwrap();
    fs::write(root.join("types/codegen/schema.d.ts"), "export {};").unwrap();
    fs::write(root.join("types/codegen/authored.ts"), "export {};").unwrap();
    symlink("types/codegen", root.join("a")).unwrap();

    assert_eq!(
        selected(&root, r#"{"include":["**/*.ts"]}"#),
        [root.join("a/authored.ts")]
    );
}

#[test]
fn explicit_file_link_and_real_entry_remain_distinct() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    for directory in ["src/a", "src/z", "shared"] {
        fs::create_dir_all(root.join(directory)).unwrap();
    }
    fs::write(root.join("src/z/count.ts"), "export {};").unwrap();
    symlink("../z/count.ts", root.join("src/a/count.ts")).unwrap();
    symlink("../shared", root.join("src/link")).unwrap();

    assert_eq!(
        selected(&root, r#"{"files":["src/a/count.ts"],"include":["src"]}"#),
        [root.join("src/a/count.ts"), root.join("src/z/count.ts")]
    );
}

#[test]
fn replay_does_not_reintroduce_an_excluded_project_base() {
    let temp = tempfile::tempdir().unwrap();
    let workspace = temp.path().canonicalize().unwrap();
    let root = workspace.join("project");
    fs::create_dir(&root).unwrap();
    fs::write(root.join("count.ts"), "export {};").unwrap();
    symlink("project", workspace.join("a")).unwrap();

    assert!(
        selected(
            &root,
            r#"{"include":["../**/*.ts"],"exclude":["../project/**"]}"#
        )
        .is_empty()
    );
}

#[test]
fn linked_alias_excludes_nuxt_manifests_but_retains_other_declarations() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    fs::create_dir_all(root.join(".nuxt/types")).unwrap();
    fs::write(root.join(".nuxt/imports.d.ts"), "export {};").unwrap();
    fs::write(root.join(".nuxt/types/imports.d.ts"), "export {};").unwrap();
    fs::write(root.join(".nuxt/types/other.d.ts"), "export {};").unwrap();
    symlink(".nuxt", root.join("a")).unwrap();

    assert_eq!(
        selected(&root, r#"{"include":["**/*.ts"]}"#),
        [root.join("a/types/other.d.ts")]
    );
}

#[test]
fn split_program_inputs_keep_the_authored_linked_source() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    fs::create_dir_all(root.join("app/src")).unwrap();
    fs::create_dir(root.join("app/shared")).unwrap();
    let solution = root.join("tsconfig.json");
    let app = root.join("app/tsconfig.json");
    fs::write(&solution, r#"{"files":[],"references":[{"path":"./app"}]}"#).unwrap();
    fs::write(&app, r#"{"include":["src/a/**/*.ts"]}"#).unwrap();
    fs::write(root.join("app/shared/main.ts"), "export {};").unwrap();
    symlink("../shared", root.join("app/src/a")).unwrap();
    let source = root.join("app/src/a/main.ts");

    let groups = super::super::resolve_tsconfig_program_inputs(
        Some(&solution),
        std::slice::from_ref(&source),
        false,
        &mut super::super::TsconfigInputCache::default(),
    );
    assert_eq!(groups.len(), 1);
    let group = groups.first().unwrap();
    assert_eq!(group.tsconfig_path, app);
    assert_eq!(group.files, [source]);
}
