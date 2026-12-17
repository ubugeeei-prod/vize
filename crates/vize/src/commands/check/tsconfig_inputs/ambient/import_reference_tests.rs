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
    assert_eq!(
        files,
        vec![
            root.join(".nuxt/types/builder-env.d.ts"),
            root.join(".nuxt/nuxt.d.ts"),
        ]
    );
    std::fs::write(root.join(".nuxt/nuxt.d.ts"), "export {};\n").unwrap();
    let without_reference = collect_hidden_ambient_declaration_files(
        &root,
        Some(&root.join("tsconfig.json")),
        &mut TsconfigInputCache::default(),
    );
    assert_eq!(without_reference, Vec::<std::path::PathBuf>::new());
}

#[test]
fn relative_type_directive_loads_only_the_declared_global_component_entry() {
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path().canonicalize().unwrap();
    let core = root.join("packages/core");
    let plugin = root.join(".histoire/node_modules/@histoire/plugin-vue");
    std::fs::create_dir_all(&core).unwrap();
    std::fs::create_dir_all(&plugin).unwrap();
    std::fs::write(core.join("tsconfig.json"), r#"{"files":["env.d.ts"]}"#).unwrap();
    std::fs::write(
        core.join("env.d.ts"),
        "/// <reference types=\"../../.histoire/node_modules/@histoire/plugin-vue/components\" />\n",
    ).unwrap();
    let augmentation =
        "export {};\ndeclare module 'vue' { interface GlobalComponents { Story: unknown } }\n";
    std::fs::write(plugin.join("components.d.ts"), augmentation).unwrap();
    std::fs::write(plugin.join("unrelated.d.ts"), augmentation).unwrap();

    let files = collect_hidden_ambient_declaration_files(
        &core,
        Some(&core.join("tsconfig.json")),
        &mut TsconfigInputCache::default(),
    );
    assert_eq!(files, vec![plugin.join("components.d.ts")]);
}
