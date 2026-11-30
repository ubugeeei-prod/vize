//! Which mirrored JavaScript files the program has as roots.

use std::path::Path;

fn write(root: &Path, relative: &str, content: &str) -> std::path::PathBuf {
    let path = root.join(relative);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(&path, content).unwrap();
    path
}

#[test]
fn javascript_with_a_mirrored_declaration_is_not_a_program_root() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    write(&root, "src/declared.js", "export const declared = 1;\n");
    write(
        &root,
        "src/declared.d.ts",
        "export declare const declared: number;\n",
    );
    write(&root, "src/plain.js", "export const plain = 1;\n");
    let source = write(
        &root,
        "src/use.ts",
        "import { declared } from './declared.js';\nimport { plain } from './plain.js';\nvoid declared; void plain;\n",
    );
    let mut project = crate::batch::VirtualProject::new(&root).unwrap();
    project.register_path(&source).unwrap();
    let mut mirrored: Vec<_> = project
        .passthrough_files
        .keys()
        .map(|path| path.strip_prefix(project.virtual_root()).unwrap())
        .collect();
    mirrored.sort();
    assert_eq!(
        mirrored,
        ["src/declared.d.ts", "src/declared.js", "src/plain.js"].map(Path::new)
    );
    let javascript: Vec<_> = project
        .javascript_passthrough_files()
        .map(|path| path.strip_prefix(project.virtual_root()).unwrap())
        .collect();
    assert_eq!(javascript, [Path::new("src/plain.js")]);
}
