#![expect(clippy::disallowed_methods, reason = "fixtures use std strings")]
#![expect(clippy::disallowed_macros, reason = "fixtures use std strings")]
use std::path::{Path, PathBuf};

use super::{
    collect_ambient_declaration_files, collect_content_mapper_ambient_declarations,
    collect_hidden_ambient_declaration_files,
};
use crate::commands::check::tsconfig_inputs::TsconfigInputCache;

fn write(root: &Path, rel: &str, content: &str) {
    let path = root.join(rel);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, content).unwrap();
}

fn unique_case_dir(name: &str) -> PathBuf {
    static NEXT_CASE_ID: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
    let case_id = NEXT_CASE_ID.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    std::env::temp_dir().join(format!(
        "vize-ambient-{name}-{}-{case_id}",
        std::process::id()
    ))
}

fn relative_paths(root: &Path, files: &[PathBuf]) -> Vec<String> {
    files
        .iter()
        .map(|path| {
            path.strip_prefix(root)
                .unwrap()
                .to_string_lossy()
                .replace('\\', "/")
        })
        .collect()
}

#[test]
fn content_mapper_ambient_collection_opens_only_declaration_inputs() {
    let root = unique_case_dir("content-mapper-declarations-only");
    let _ = std::fs::remove_dir_all(&root);
    for index in 0..256 {
        write(
            &root,
            &format!("src/generated/module-{index}.ts"),
            "export {}; declare global { interface Unrelated {} }\n",
        );
    }
    write(
        &root,
        "src/auto-imports.d.ts",
        "/// <reference path=\"./template-ref.d.ts\" />\nexport {};\n",
    );
    write(
        &root,
        "src/template-ref.d.ts",
        "export {}; declare global { const useTemplateRef: typeof import('vue')['useTemplateRef']; }\n",
    );
    write(&root, "tsconfig.json", r#"{ "include": ["src"] }"#);

    let project_root = root.canonicalize().unwrap();
    let files = collect_content_mapper_ambient_declarations(
        &project_root,
        &project_root.join("tsconfig.json"),
        &mut TsconfigInputCache::default(),
    )
    .files;

    // The reference-only manifest is part of the program graph too: editing
    // its references changes ownership, so it is watched (#13093).
    assert_eq!(
        relative_paths(&project_root, &files),
        vec!["src/auto-imports.d.ts", "src/template-ref.d.ts"]
    );
    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn hidden_ambient_collection_follows_references_from_visible_declarations() {
    let root = unique_case_dir("visible-reference-roots");
    let _ = std::fs::remove_dir_all(&root);
    write(
        &root,
        "env.d.ts",
        "/// <reference path=\"./types/raw.d.ts\" />\nexport {};\n",
    );
    write(
        &root,
        "types/raw.d.ts",
        "/// <reference path=\"./nested.d.ts\" />\ndeclare module '*?raw' { const source: string; export default source; }\n",
    );
    write(
        &root,
        "types/nested.d.ts",
        "interface ImportMeta { glob(pattern: string): unknown; }\n",
    );
    write(&root, "src/a.ts", "export const a = 1;\n");
    write(
        &root,
        "tsconfig.json",
        r#"{ "include": ["env.d.ts", "src/**/*"] }"#,
    );

    let project_root = root.canonicalize().unwrap();
    let files = collect_hidden_ambient_declaration_files(
        &project_root,
        Some(&project_root.join("tsconfig.json")),
        None,
        &mut TsconfigInputCache::default(),
    );

    assert_eq!(
        relative_paths(&project_root, &files),
        vec!["types/raw.d.ts", "types/nested.d.ts"]
    );
    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn ambient_collection_skips_export_only_generated_declaration_modules() {
    let root = unique_case_dir("generated-dts");
    let _ = std::fs::remove_dir_all(&root);
    write(
        &root,
        "types/codegen/schema.d.ts",
        "export enum AimQuestionDisplayKind { Text = 'TEXT' }\nexport type AimQuestion = { kind: AimQuestionDisplayKind };\n",
    );
    write(
        &root,
        "src/globals.d.ts",
        "export {};\ndeclare global { type GlobalTabType = 'a' | 'b'; }\n",
    );
    write(
        &root,
        "src/env.d.ts",
        "declare const APP_VERSION: string;\n",
    );
    write(&root, "src/shims.d.ts", "declare module '*.css';\n");
    write(
        &root,
        "tsconfig.json",
        r#"{
  "include": ["src/**/*.d.ts", "types/codegen/schema.d.ts"]
}"#,
    );

    let project_root = root.canonicalize().unwrap();
    let files = collect_ambient_declaration_files(
        &project_root,
        Some(&project_root.join("tsconfig.json")),
        &mut TsconfigInputCache::default(),
    );

    assert_eq!(
        relative_paths(&project_root, &files),
        vec!["src/env.d.ts", "src/globals.d.ts", "src/shims.d.ts"]
    );
    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn ambient_collection_loads_module_declaration_suffixes() {
    let root = unique_case_dir("module-suffixes");
    let _ = std::fs::remove_dir_all(&root);
    write(&root, "src/App.vue", "<template><div /></template>\n");
    write(
        &root,
        "src/env.d.mts",
        "/// <reference path=\"./feature-flags.d.cts\" />\nexport {};\n",
    );
    write(
        &root,
        "src/feature-flags.d.cts",
        "export {};\ndeclare global { interface ImportMeta { vfFeature: boolean } }\n",
    );
    write(
        &root,
        "src/globals.d.mts",
        "declare const APP_VERSION: string;\n",
    );
    write(
        &root,
        "src/generated.d.cts",
        "export type GeneratedOnly = { ok: true };\n",
    );
    write(
        &root,
        "tsconfig.json",
        r#"{
  "include": ["src/**/*"]
}"#,
    );

    let project_root = root.canonicalize().unwrap();
    let files = collect_ambient_declaration_files(
        &project_root,
        Some(&project_root.join("tsconfig.json")),
        &mut TsconfigInputCache::default(),
    );

    assert_eq!(
        relative_paths(&project_root, &files),
        vec!["src/feature-flags.d.cts", "src/globals.d.mts"]
    );
    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn ambient_collection_loads_compiler_options_type_packages() {
    let root = unique_case_dir("compiler-options-types");
    let _ = std::fs::remove_dir_all(&root);
    write(&root, "src/App.vue", "<template><div /></template>\n");
    write(
        &root,
        "node_modules/@nuxt/types/package.json",
        r#"{ "types": "app.d.ts" }"#,
    );
    write(
        &root,
        "node_modules/@nuxt/types/app.d.ts",
        "export interface Context { app: unknown }\n",
    );
    write(
        &root,
        "node_modules/nuxt-i18n/package.json",
        r#"{ "types": "index.d.ts" }"#,
    );
    write(
        &root,
        "node_modules/nuxt-i18n/index.d.ts",
        "export {};\ndeclare module \"@nuxt/types\" { interface Context { i18n: unknown } }\n",
    );
    write(
        &root,
        "tsconfig.json",
        r#"{
  "compilerOptions": {
    "types": ["@nuxt/types", "nuxt-i18n"]
  },
  "include": ["src/**/*"]
}"#,
    );

    let project_root = root.canonicalize().unwrap();
    let files = collect_ambient_declaration_files(
        &project_root,
        Some(&project_root.join("tsconfig.json")),
        &mut TsconfigInputCache::default(),
    );

    let relative = relative_paths(&project_root, &files);
    assert!(
        relative.contains(&"node_modules/@nuxt/types/app.d.ts".to_string()),
        "{relative:?}"
    );
    assert!(
        relative.contains(&"node_modules/nuxt-i18n/index.d.ts".to_string()),
        "{relative:?}"
    );
    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn ambient_collection_loads_compiler_options_module_declaration_packages() {
    let root = unique_case_dir("compiler-options-module-types");
    let _ = std::fs::remove_dir_all(&root);
    write(&root, "src/App.vue", "<template><div /></template>\n");
    write(
        &root,
        "node_modules/modern-env/package.json",
        r#"{ "types": "index.d.mts" }"#,
    );
    write(
        &root,
        "node_modules/modern-env/index.d.mts",
        "/// <reference path=\"./globals.d.cts\" />\nexport {};\n",
    );
    write(
        &root,
        "node_modules/modern-env/globals.d.cts",
        "export {};\ndeclare global { const MODERN_ENV: true }\n",
    );
    write(
        &root,
        "tsconfig.json",
        r#"{
  "compilerOptions": {
    "types": ["modern-env"]
  },
  "include": ["src/**/*"]
}"#,
    );

    let project_root = root.canonicalize().unwrap();
    let files = collect_ambient_declaration_files(
        &project_root,
        Some(&project_root.join("tsconfig.json")),
        &mut TsconfigInputCache::default(),
    );

    let relative = relative_paths(&project_root, &files);
    assert!(
        relative.contains(&"node_modules/modern-env/index.d.mts".to_string()),
        "{relative:?}"
    );
    assert!(
        relative.contains(&"node_modules/modern-env/globals.d.cts".to_string()),
        "{relative:?}"
    );
    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn ambient_collection_keeps_vue_plugin_globals_from_exported_type_package() {
    let root = unique_case_dir("compiler-options-vue-plugin-types");
    let _ = std::fs::remove_dir_all(&root);
    write(&root, "src/App.vue", "<template><VpButton /></template>\n");
    write(
        &root,
        "node_modules/vue-plugin/package.json",
        r#"{
  "exports": {
    "./components": {
      "types": "./components.d.ts",
      "import": "./components.mjs"
    }
  }
}"#,
    );
    write(
        &root,
        "node_modules/vue-plugin/components.d.ts",
        "export {};\ndeclare module \"vue\" { export interface GlobalComponents { VpButton: unknown } }\n",
    );
    write(
        &root,
        "node_modules/vue-plugin/components.mjs",
        "export {}\n",
    );
    write(
        &root,
        "tsconfig.json",
        r#"{
  "compilerOptions": {
    "types": ["vue-plugin/components"]
  },
  "include": ["src/**/*"]
}"#,
    );

    let project_root = root.canonicalize().unwrap();
    let files = collect_ambient_declaration_files(
        &project_root,
        Some(&project_root.join("tsconfig.json")),
        &mut TsconfigInputCache::default(),
    );

    assert!(
        relative_paths(&project_root, &files)
            .contains(&"node_modules/vue-plugin/components.d.ts".to_string()),
        "{files:?}"
    );
    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn ambient_collection_resolves_compiler_options_types_from_tsconfig_dir() {
    let root = unique_case_dir("compiler-options-types-nested");
    let _ = std::fs::remove_dir_all(&root);
    let app_dir = root.join("packages/app");
    write(&app_dir, "src/App.vue", "<template><div /></template>\n");
    write(
        &app_dir,
        "node_modules/vue/package.json",
        r#"{ "exports": { "./jsx": "./jsx.d.ts" } }"#,
    );
    write(
        &app_dir,
        "node_modules/vue/jsx.d.ts",
        "export {};\ndeclare global { namespace JSX { interface IntrinsicElements { div: unknown } } }\n",
    );
    write(
        &app_dir,
        "tsconfig.json",
        r#"{
  "compilerOptions": {
    "types": ["vue/jsx"]
  },
  "include": ["src/**/*"]
}"#,
    );

    let project_root = root.canonicalize().unwrap();
    let files = collect_ambient_declaration_files(
        &project_root,
        Some(&project_root.join("packages/app/tsconfig.json")),
        &mut TsconfigInputCache::default(),
    );

    assert!(
        relative_paths(&project_root, &files)
            .contains(&"packages/app/node_modules/vue/jsx.d.ts".to_string()),
        "{files:?}"
    );
    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn ambient_collection_keeps_selected_source_modules_that_augment_modules() {
    let root = unique_case_dir("module-augmentation-sources");
    let _ = std::fs::remove_dir_all(&root);
    write(
        &root,
        "src/components/index.ts",
        "import MkSuspense from './MkSuspense.vue'\ndeclare module 'vue' {\n  export interface GlobalComponents { MkSuspense: typeof MkSuspense }\n}\nexport default [MkSuspense]\n",
    );
    write(
        &root,
        "src/router.ts",
        "export {}\ndeclare global { interface Window { app: unknown } }\n",
    );
    write(&root, "src/util.ts", "export const value = 1\n");
    // A script without imports or exports is not a module, so this is no augmentation.
    write(&root, "src/script.ts", "declare module 'x'\n");
    write(&root, "src/components/MkSuspense.vue", "<template />\n");
    write(
        &root,
        "tsconfig.json",
        r#"{ "include": ["src/**/*.ts", "src/**/*.vue"] }"#,
    );

    let project_root = root.canonicalize().unwrap();
    let mut files = collect_ambient_declaration_files(
        &project_root,
        Some(&project_root.join("tsconfig.json")),
        &mut TsconfigInputCache::default(),
    );
    files.sort();
    assert_eq!(
        relative_paths(&project_root, &files),
        vec!["src/components/index.ts", "src/router.ts"]
    );
    let _ = std::fs::remove_dir_all(&root);
}
