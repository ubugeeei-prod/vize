use std::process::Command;

use super::{corsa_requirement, link_workspace_vue, resolve_test_corsa_path};

#[test]
fn relative_installed_reference_preserves_package_and_authored_global_scope() {
    let Some(corsa_path) = corsa_requirement::required_or_skip(resolve_test_corsa_path()) else {
        return;
    };
    let fixture = tempfile::tempdir().unwrap();
    let root = fixture.path();
    let core = root.join("packages/core");
    let dependencies = root.join(".histoire/node_modules/@histoire");
    std::fs::create_dir_all(core.join("src")).unwrap();
    std::fs::create_dir_all(dependencies.join("plugin-vue")).unwrap();
    std::fs::create_dir_all(dependencies.join("shared")).unwrap();
    link_workspace_vue(root).unwrap();
    let env = r#"/// <reference types="../../.histoire/node_modules/@histoire/plugin-vue/components" />
declare const existingGlobal: string;
"#;
    for (path, text) in [
        (
            core.join("tsconfig.json"),
            r#"{
  "compilerOptions": {
    "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler",
    "strict": true, "skipLibCheck": false
  },
  "include": ["env.d.ts", "src/**/*.vue"],
  "vueCompilerOptions": { "strictTemplates": true }
}"#,
        ),
        (core.join("env.d.ts"), env),
        (
            dependencies.join("shared/package.json"),
            r#"{"name":"@histoire/shared","types":"index.d.ts"}"#,
        ),
        (
            dependencies.join("shared/index.d.ts"),
            r#"export type Layout = { type: "grid"; width?: number } | { type: "single"; iframe?: boolean };"#,
        ),
        (
            dependencies.join("plugin-vue/components.d.ts"),
            r#"import type { Layout } from "@histoire/shared";
declare const Story: new () => { $props: { layout: Layout } };
declare const Variant: new () => { $props: { title: string } };
declare module "vue" {
  interface GlobalComponents {
    Story: typeof Story;
    Variant: typeof Variant;
  }
}
"#,
        ),
        (
            core.join("src/Example.story.vue"),
            r#"<script setup lang="ts">
const existing: string = existingGlobal;
</script>
<template>
  <Story :layout="{ type: 'grid', iframe: false }" />
  <Story :layout="{ type: 'single', width: 1 }" />
  <Story :layout="{ type: 'single' }" />
  <Variant :title="123" />
  <Variant :title="existing" />
</template>
"#,
        ),
    ] {
        std::fs::write(path, text).unwrap();
    }

    for explicit in [false, true] {
        let mut command = Command::new(env!("CARGO_BIN_EXE_vize"));
        command
            .current_dir(&core)
            .env("CORSA_PATH", &corsa_path)
            .args(["check", "--tsconfig", "tsconfig.json", "--format", "json"]);
        if explicit {
            command.arg("src/**/*.vue");
        }
        let output = command.output().unwrap();
        let json: serde_json::Value =
            serde_json::from_slice(&output.stdout).unwrap_or_else(|error| {
                panic!("{error}: {}", String::from_utf8_lossy(&output.stderr));
            });
        assert_eq!(output.status.code(), Some(1), "{json}");
        let diagnostics = json["files"]
            .as_array()
            .unwrap()
            .iter()
            .flat_map(|file| file["diagnostics"].as_array().unwrap())
            .map(|issue| issue.as_str().unwrap().split_once("] ").unwrap().0)
            .collect::<Vec<_>>();
        assert_eq!(
            diagnostics,
            [
                "error:5:35 [TS2353",
                "error:6:37 [TS2353",
                "error:8:13 [TS2322"
            ],
            "{json}"
        );
        assert_eq!(std::fs::read_to_string(core.join("env.d.ts")).unwrap(), env);
    }
}
