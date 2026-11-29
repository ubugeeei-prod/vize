//! Conservative identity controls for supported runtime imports.

use super::{at, findings, project};

const RUNTIME_PACKAGES: &[&str] = &[
    "@vue/runtime-core",
    "@vue/runtime-dom",
    "@vue/reactivity",
    "vue-demi",
    "vue-termui",
    "nativescript-vue",
];

pub(super) fn runtime_package_project() -> tempfile::TempDir {
    let dir = project(&[]);
    for package in RUNTIME_PACKAGES {
        let root = dir.path().join("node_modules").join(package);
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("package.json"), r#"{"exports":"./index.js"}"#).unwrap();
        std::fs::write(
            root.join("index.js"),
            "export { ref, shallowRef } from 'vue'\n",
        )
        .unwrap();
    }
    dir
}

#[test]
fn direct_vue_imports_require_the_actual_binding_including_namespace_calls() {
    let dir = runtime_package_project();
    for package in ["vue", "vue-termui", "@vue/runtime-core"] {
        for namespace in [false, true] {
            let (import, call, shadow) = if namespace {
                (
                    format!("import * as tools from '{package}'"),
                    "tools.ref(null)",
                    "const tools = { ref: value => ({ value }) };",
                )
            } else {
                (
                    format!("import {{ ref as makeRef }} from '{package}'"),
                    "makeRef(null)",
                    "function makeRef(value) { return { value } }",
                )
            };
            for shadowed in [false, true] {
                let declaration = if shadowed { shadow } else { "" };
                let sfc = format!(
                    "<script>\n{import}\nexport default {{ setup() {{ {declaration} const root = {call}; return {{ root }} }} }}\n</script>\n<template><div ref=\"root\" /></template>\n"
                );
                let expected = if shadowed { vec![] } else { at(&sfc, call) };
                assert_eq!(
                    findings(dir.path(), "Direct.vue", &sfc),
                    expected,
                    "{package} namespace={namespace} shadowed={shadowed}"
                );
            }
        }
    }
}

#[test]
fn package_names_require_an_actual_runtime_reexport_instead_of_brand_authority() {
    for package in RUNTIME_PACKAGES {
        for (entry, reports) in [
            ("missing", false),
            ("types-only", false),
            ("local", false),
            ("vue", true),
        ] {
            let dir = project(&[]);
            if entry != "missing" {
                let root = dir.path().join("node_modules").join(package);
                std::fs::create_dir_all(&root).unwrap();
                if entry == "types-only" {
                    std::fs::write(
                        root.join("package.json"),
                        r#"{"exports":{"types":"./index.d.ts"}}"#,
                    )
                    .unwrap();
                    std::fs::write(root.join("index.d.ts"), "export { ref } from 'vue'\n").unwrap();
                } else {
                    std::fs::write(root.join("package.json"), r#"{"exports":"./index.js"}"#)
                        .unwrap();
                    let source = if entry == "vue" {
                        "export { ref } from 'vue'\n"
                    } else {
                        "export const ref = value => ({ value })\n"
                    };
                    std::fs::write(root.join("index.js"), source).unwrap();
                }
            }
            let sfc = format!(
                "<script setup lang=\"ts\">\nimport {{ ref }} from '{package}'\nconst root = ref(null)\n</script>\n<template><div ref=\"root\" /></template>\n"
            );
            let expected = if reports {
                at(&sfc, "ref(null)")
            } else {
                vec![]
            };
            assert_eq!(
                findings(dir.path(), "RuntimePackage.vue", &sfc),
                expected,
                "{package} {entry}"
            );
        }
    }
}

#[test]
fn explicit_package_targets_do_not_substitute_missing_javascript() {
    for extension in ["js", "mjs", "cjs"] {
        let source_extension = match extension {
            "mjs" => "mts",
            "cjs" => "cts",
            _ => "ts",
        };
        for exports in [false, true] {
            let dir = project(&[]);
            let root = dir.path().join("node_modules/tools");
            std::fs::create_dir_all(&root).unwrap();
            let manifest = if exports {
                format!(r#"{{"exports":{{"./factory":"./factory.{extension}"}}}}"#)
            } else {
                "{}".to_owned()
            };
            std::fs::write(root.join("package.json"), manifest).unwrap();
            std::fs::write(
                root.join(format!("factory.{source_extension}")),
                "export { ref as makeRef } from 'vue'\n",
            )
            .unwrap();
            let specifier = if exports {
                "tools/factory".to_owned()
            } else {
                format!("tools/factory.{extension}")
            };
            let sfc = format!(
                "<script setup lang=\"ts\">\nimport {{ makeRef }} from '{specifier}'\nconst root = makeRef(null)\n</script>\n<template><div ref=\"root\" /></template>\n"
            );
            assert_eq!(
                findings(dir.path(), "MissingEntry.vue", &sfc),
                vec![],
                "{specifier}"
            );
        }
    }
}

#[test]
fn missing_first_runtime_target_cannot_fall_through_to_a_vue_factory() {
    for exports in [
        r#"{"import":"./missing.js","default":"./factory.js"}"#,
        r#"["./missing.js","./factory.js"]"#,
    ] {
        let dir = project(&[]);
        let root = dir.path().join("node_modules/tools");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(
            root.join("package.json"),
            format!(r#"{{"exports":{exports}}}"#),
        )
        .unwrap();
        std::fs::write(
            root.join("factory.js"),
            "export { ref as makeRef } from 'vue'\n",
        )
        .unwrap();
        let sfc = "<script setup lang=\"ts\">\nimport { makeRef } from 'tools'\nconst root = makeRef(null)\n</script>\n<template><div ref=\"root\" /></template>\n";
        assert_eq!(
            findings(dir.path(), "Fallback.vue", sfc),
            vec![],
            "{exports}"
        );
    }
}

#[cfg(unix)]
#[test]
fn physical_linked_package_imports_keep_exact_javascript_file_authority() {
    let dir = project(&[
        (
            "workspace/missing/package.json",
            r#"{"exports":"./index.js"}"#,
        ),
        (
            "workspace/missing/index.js",
            "export { makeRef } from './factory.js'\n",
        ),
        (
            "workspace/missing/factory.ts",
            "export { ref as makeRef } from 'vue'\n",
        ),
        (
            "workspace/supported/package.json",
            r#"{"exports":"./index.js"}"#,
        ),
        (
            "workspace/supported/index.js",
            "export { makeRef } from './factory.js'\n",
        ),
        (
            "workspace/supported/factory.js",
            "export { ref as makeRef } from 'vue'\n",
        ),
        (
            "source-factory.ts",
            "export { ref as makeRef } from 'vue'\n",
        ),
    ]);
    std::fs::create_dir_all(dir.path().join("node_modules")).unwrap();
    for package in ["missing", "supported"] {
        std::os::unix::fs::symlink(
            dir.path().join("workspace").join(package),
            dir.path().join("node_modules").join(package),
        )
        .unwrap();
    }
    for (specifier, reports) in [
        ("missing", false),
        ("supported", true),
        ("./source-factory.js", true),
    ] {
        let sfc = format!(
            "<script setup lang=\"ts\">\nimport {{ makeRef }} from '{specifier}'\nconst root = makeRef(null)\n</script>\n<template><div ref=\"root\" /></template>\n"
        );
        let expected = if reports {
            at(&sfc, "makeRef(null)")
        } else {
            vec![]
        };
        assert_eq!(
            findings(dir.path(), "Linked.vue", &sfc),
            expected,
            "{specifier}"
        );
    }
}

#[test]
fn an_unsupported_javascript_project_alias_cannot_fall_through_to_a_vue_package() {
    let dir = project(&[
        (
            "tsconfig.json",
            r#"{"compilerOptions":{"baseUrl":".","paths":{"tools":["./local.ts"],"factory":["./factory.ts"]}}}"#,
        ),
        ("entry.js", "export { ref as makeRef } from 'tools'\n"),
        ("local.ts", "export const ref = value => ({ value })\n"),
        ("factory.ts", "export { ref as makeRef } from 'vue'\n"),
        (
            "node_modules/tools/package.json",
            r#"{"exports":"./index.js"}"#,
        ),
        ("node_modules/tools/index.js", "export { ref } from 'vue'\n"),
    ]);
    for (specifier, reports) in [("./entry.js", false), ("factory", true)] {
        let sfc = format!(
            "<script setup lang=\"ts\">\nimport {{ makeRef }} from '{specifier}'\nconst root = makeRef(null)\n</script>\n<template><div ref=\"root\" /></template>\n"
        );
        let expected = if reports {
            at(&sfc, "makeRef(null)")
        } else {
            vec![]
        };
        assert_eq!(
            findings(dir.path(), "Alias.vue", &sfc),
            expected,
            "{specifier}"
        );
    }
}

#[test]
fn unmodeled_runtime_typescript_exports_abstain_before_following_stars() {
    let dir = project(&[("vue.ts", "export { ref as makeRef } from 'vue'\n")]);
    for (declaration, reports) in [
        (
            "namespace local { export function makeRef(value: unknown) { return { value } } }\nexport import makeRef = local.makeRef",
            false,
        ),
        ("export enum makeRef { Value }", false),
        ("export namespace makeRef { export const value = 1 }", false),
        ("export type TypeOnly = unknown", true),
        ("export interface TypeOnly { value: unknown }", true),
    ] {
        std::fs::write(
            dir.path().join("barrel.ts"),
            format!("{declaration}\nexport * from './vue'\n"),
        )
        .unwrap();
        let sfc = "<script setup lang=\"ts\">\nimport { makeRef } from './barrel'\nconst root = makeRef(null)\n</script>\n<template><div ref=\"root\" /></template>\n";
        let expected = if reports {
            at(sfc, "makeRef(null)")
        } else {
            vec![]
        };
        assert_eq!(
            findings(dir.path(), "RuntimeTs.vue", sfc),
            expected,
            "{declaration}"
        );
    }
}

#[test]
fn declaration_candidates_and_custom_require_routes_do_not_prove_factories() {
    let dir = project(&[
        (
            "tsconfig.json",
            r#"{"compilerOptions":{"moduleResolution":"bundler","customConditions":["require","types"]}}"#,
        ),
        ("tools.d.ts", "export { ref as makeRef } from 'vue'\n"),
        ("factory.ts", "export { ref as makeRef } from 'vue'\n"),
        (
            "node_modules/wrapper/package.json",
            r#"{"exports":{"require":"./factory.js","import":"./local.js"}}"#,
        ),
        (
            "node_modules/wrapper/factory.js",
            "export { ref as makeRef } from 'vue'\n",
        ),
        (
            "node_modules/wrapper/local.js",
            "export const makeRef = value => ({ value })\n",
        ),
        (
            "node_modules/factory/package.json",
            r#"{"exports":{"require":"./local.js","import":"./factory.js"}}"#,
        ),
        (
            "node_modules/factory/factory.js",
            "export { ref as makeRef } from 'vue'\n",
        ),
        (
            "node_modules/factory/local.js",
            "export const makeRef = value => ({ value })\n",
        ),
    ]);
    for (specifier, reports) in [
        ("./tools.d", false),
        ("./tools.d.js", false),
        ("wrapper", false),
        ("factory", true),
        ("./factory.js", true),
    ] {
        let sfc = format!(
            "<script setup lang=\"ts\">\nimport {{ makeRef }} from '{specifier}'\nconst root = makeRef(null)\n</script>\n<template><div ref=\"root\" /></template>\n"
        );
        let expected = if reports {
            at(&sfc, "makeRef(null)")
        } else {
            vec![]
        };
        assert_eq!(
            findings(dir.path(), "Candidate.vue", &sfc),
            expected,
            "{specifier}"
        );
    }
}
