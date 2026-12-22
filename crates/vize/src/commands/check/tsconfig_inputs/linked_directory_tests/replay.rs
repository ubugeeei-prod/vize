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
