//! Import-only declarations reached by an owned manifest retain their effects.
#![expect(clippy::unwrap_used, reason = "fixture assertions panic")]

use super::{
    collect_ambient_declaration_files, collect_hidden_ambient_declaration_files,
    collect_installed_type_references, normalize_input_path,
};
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
    let root = normalize_input_path(directory.path());
    let core = root.join("packages/core");
    let env = core.join("env.d.ts");
    let tsconfig = core.join("tsconfig.json");
    let plugin = root.join(".histoire/node_modules/@histoire/plugin-vue");
    std::fs::create_dir_all(&core).unwrap();
    std::fs::create_dir_all(&plugin).unwrap();
    std::fs::write(&tsconfig, r#"{"files":["env.d.ts"]}"#).unwrap();
    let augmentation =
        "export {};\ndeclare module 'vue' { interface GlobalComponents { Story: unknown } }\n";
    std::fs::write(plugin.join("components.d.ts"), augmentation).unwrap();
    std::fs::write(plugin.join("unrelated.d.ts"), augmentation).unwrap();

    for directive in [
        r#"/// <reference types="../../.histoire/node_modules/@histoire/plugin-vue/components" />"#,
        "/// <reference types \t=\t '..\\..\\.histoire\\node_modules\\@histoire\\plugin-vue\\components.d.ts' />",
    ] {
        let ignored = r#"/// <reference types="../../.histoire/node_modules/@histoire/plugin-vue/unrelated" />"#;
        let body = vize_shared_lib::cstr!(
            "declare const existingGlobal: string;\r\ndeclare let text: `\r\n{directive}\r\n{ignored}\r\n`;\r\n{ignored}\r\n"
        );
        let authored = vize_shared_lib::cstr!("{directive}\r\n{body}");
        std::fs::write(&env, &authored).unwrap();
        let files = collect_ambient_declaration_files(
            &core,
            Some(&tsconfig),
            &mut TsconfigInputCache::default(),
        );
        assert_eq!(files, [env.clone()]);

        let target = normalize_input_path(&plugin.join("components.d.ts"));
        let literal = serde_json::to_string(&target.to_string_lossy().replace('\\', "/")).unwrap();
        let stub = vize_shared_lib::cstr!("// @vize-module-augmentation\nimport {literal};");
        let mut overrides = vize_shared_lib::FxHashMap::default();
        assert_eq!(
            collect_installed_type_references(&files, &core, Some(&tsconfig), &mut overrides),
            [stub]
        );
        assert_eq!(
            overrides.get(&env).map(|source| source.as_str()),
            Some(vize_shared_lib::cstr!("{}\r\n{body}", " ".repeat(directive.len())).as_str()),
        );
        assert_eq!(std::fs::read_to_string(&env).unwrap(), authored.as_str());
        overrides.clear();
        assert!(
            collect_installed_type_references(
                &[env.clone(), target],
                &core,
                Some(&tsconfig),
                &mut overrides
            )
            .is_empty()
        );
        assert!(overrides.is_empty());
    }
}

#[test]
fn relative_type_directive_obeys_node_esm_and_ignores_directory_spelling() {
    let directory = tempfile::tempdir().unwrap();
    let root = normalize_input_path(directory.path());
    std::fs::write(root.join("package.json"), r#"{"type":"module"}"#).unwrap();
    std::fs::write(
        root.join("base.json"),
        r#"{"compilerOptions":{"module":"NodeNext"}}"#,
    )
    .unwrap();
    let tsconfig = root.join("tsconfig.json");
    std::fs::write(
        &tsconfig,
        r#"{"extends":"./base.json","files":["env.d.ts","env.d.cts"]}"#,
    )
    .unwrap();
    std::fs::write(
        root.join("env.d.ts"),
        r#"
/// <reference types="./extensionless" />
/// <reference types="./explicit.d.ts" />
/// <reference types="./directory/" resolution-mode="require" />
/// <reference types="./mode-override" resolution-mode = "require" />
"#,
    )
    .unwrap();
    std::fs::write(
        root.join("env.d.cts"),
        r#"/// <reference types="./commonjs" />"#,
    )
    .unwrap();
    for file in [
        "commonjs",
        "extensionless",
        "explicit",
        "directory",
        "mode-override",
    ] {
        std::fs::write(
            root.join(vize_shared_lib::cstr!("{file}.d.ts")),
            "declare const value: string;",
        )
        .unwrap();
    }

    let mut files = collect_hidden_ambient_declaration_files(
        &root,
        Some(&tsconfig),
        &mut TsconfigInputCache::default(),
    );
    files.sort();
    assert_eq!(
        files,
        vec![
            root.join("commonjs.d.ts"),
            root.join("explicit.d.ts"),
            root.join("mode-override.d.ts")
        ]
    );
}
