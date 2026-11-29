//! Conservative identity controls for supported runtime imports.

use super::{at, findings, project};

#[test]
fn direct_vue_imports_require_the_actual_binding_including_namespace_calls() {
    let dir = project(&[]);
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
