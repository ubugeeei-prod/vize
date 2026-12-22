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
