#![expect(clippy::disallowed_macros, reason = "fixtures use std strings")]

use super::super::{
    DeclarationContents, resolve_type_reference_declaration_files_with_mode_reading,
};
use std::path::Path;

fn write(root: &Path, path: &str, source: &str) {
    let path = root.join(path);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, source).unwrap();
}

fn resolve(root: &Path, name: &str, mode: &str) -> Vec<String> {
    resolve_type_reference_declaration_files_with_mode_reading(
        root,
        name,
        Some(mode),
        &super::TypeReferenceContext::new(root, None),
        &mut DeclarationContents::default(),
    )
    .into_iter()
    .map(|path| {
        path.strip_prefix(root)
            .unwrap()
            .to_str()
            .unwrap()
            .replace('\\', "/")
    })
    .collect()
}

#[test]
fn mode_conditions_preserve_authored_order_and_exclude_the_opposite_mode() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    for file in ["import.d.mts", "require.d.cts", "first.d.ts"] {
        write(
            root,
            &format!("node_modules/mode-kit/{file}"),
            "export {};\n",
        );
    }
    write(
        root,
        "node_modules/mode-kit/package.json",
        r#"{ "exports": { ".": { "import": "./import.d.mts", "require": "./require.d.cts", "types": "./first.d.ts" } } }"#,
    );
    assert_eq!(
        resolve(root, "mode-kit", "require"),
        ["node_modules/mode-kit/require.d.cts"]
    );
    assert_eq!(
        resolve(root, "mode-kit", "import"),
        ["node_modules/mode-kit/import.d.mts"]
    );
    write(
        root,
        "node_modules/mode-kit/package.json",
        r#"{ "exports": { ".": { "types": "./first.d.ts", "require": "./require.d.cts", "import": "./import.d.mts" } } }"#,
    );
    assert_eq!(
        resolve(root, "mode-kit", "require"),
        ["node_modules/mode-kit/first.d.ts"]
    );
}

#[test]
fn subpath_modes_and_single_declaration_entries_remain_supported() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    write(
        root,
        "node_modules/mode-kit/package.json",
        r#"{ "exports": { "./worker": { "require": [{ "unselected": "./wrong.d.ts" }, { "types": "./worker.d.cts" }], "import": { "types": "./wrong.d.ts" } } } }"#,
    );
    write(root, "node_modules/mode-kit/wrong.d.ts", "export {};\n");
    write(root, "node_modules/mode-kit/worker.d.cts", "export {};\n");
    assert_eq!(
        resolve(root, "mode-kit/worker", "require"),
        ["node_modules/mode-kit/worker.d.cts"]
    );
    write(
        root,
        "node_modules/single-kit/package.json",
        r#"{ "types": "./index.d.ts" }"#,
    );
    write(root, "node_modules/single-kit/index.d.ts", "export {};\n");
    for mode in ["require", "import"] {
        assert_eq!(
            resolve(root, "single-kit", mode),
            ["node_modules/single-kit/index.d.ts"]
        );
    }
}

#[test]
fn explicit_modes_do_not_cross_closed_exports_or_unknown_conditions() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    write(
        root,
        "node_modules/closed-kit/package.json",
        r#"{ "types": "./index.d.ts", "exports": { ".": { "import": "./index.d.ts" } } }"#,
    );
    write(root, "node_modules/closed-kit/index.d.ts", "export {};\n");
    assert_eq!(resolve(root, "closed-kit", "require"), Vec::<String>::new());
    assert_eq!(resolve(root, "closed-kit", "invalid"), Vec::<String>::new());
}

#[test]
fn duplicate_keys_keep_json_values_and_position_with_trailing_comments() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    for file in ["old.d.ts", "fallback.d.ts", "last.d.cts"] {
        write(
            root,
            &format!("node_modules/mode-kit/{file}"),
            "export {};\n",
        );
    }
    write(
        root,
        "node_modules/mode-kit/package.json",
        r#"{ "exports": "./old.d.ts", "exports": { ".": { "require": "./old.d.ts", "types": "./fallback.d.ts", "require": "./last.d.cts" } } } // package note"#,
    );
    assert_eq!(
        resolve(root, "mode-kit", "require"),
        ["node_modules/mode-kit/last.d.cts"]
    );
}

#[test]
fn default_context_uses_the_typescript_bundler_conditions() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    write(
        root,
        "node_modules/mode-kit/package.json",
        r#"{"exports":{".":{"node":"./node.d.ts","default":"./default.d.ts"}}}"#,
    );
    write(root, "node_modules/mode-kit/node.d.ts", "export {};\n");
    write(root, "node_modules/mode-kit/default.d.ts", "export {};\n");
    assert_eq!(
        resolve(root, "mode-kit", "require"),
        ["node_modules/mode-kit/default.d.ts"]
    );
}
