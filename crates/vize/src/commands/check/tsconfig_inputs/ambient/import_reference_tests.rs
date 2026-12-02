//! Import-only declarations reached by an owned manifest retain their effects.
#![expect(clippy::unwrap_used, reason = "fixture assertions panic")]

use super::collect_hidden_ambient_declaration_files;
use crate::commands::check::tsconfig_inputs::TsconfigInputCache;

#[test]
fn owned_nuxt_reference_imports_are_kept_without_admitting_hidden_siblings() {
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path().canonicalize().unwrap();
    std::fs::create_dir_all(root.join(".nuxt/types")).unwrap();
    std::fs::create_dir_all(root.join("app/utils")).unwrap();
    for (name, source) in [
        (
            "tsconfig.json",
            r#"{"files":[],"references":[{"path":".nuxt/tsconfig.app.json"}]}"#,
        ),
        (
            ".nuxt/tsconfig.app.json",
            r#"{"include":["./nuxt.d.ts","../app/**/*.ts"]}"#,
        ),
        (
            ".nuxt/nuxt.d.ts",
            "/// <reference path=\"types/builder-env.d.ts\" />\nexport {};\n",
        ),
        (".nuxt/types/builder-env.d.ts", "import \"vite/client\";\n"),
        (".nuxt/types/unowned.d.ts", "import \"other/client\";\n"),
        (
            "app/utils/registry.ts",
            "export const modules = import.meta.glob('./*.vue');\n",
        ),
    ] {
        std::fs::write(root.join(name), source).unwrap();
    }
    let files = collect_hidden_ambient_declaration_files(
        &root,
        Some(&root.join("tsconfig.json")),
        &mut TsconfigInputCache::default(),
    );
    assert!(files.contains(&root.join(".nuxt/types/builder-env.d.ts")));
    assert!(!files.contains(&root.join(".nuxt/types/unowned.d.ts")));
    std::fs::write(root.join(".nuxt/nuxt.d.ts"), "export {};\n").unwrap();
    let without_reference = collect_hidden_ambient_declaration_files(
        &root,
        Some(&root.join("tsconfig.json")),
        &mut TsconfigInputCache::default(),
    );
    assert!(!without_reference.contains(&root.join(".nuxt/types/builder-env.d.ts")));
}
