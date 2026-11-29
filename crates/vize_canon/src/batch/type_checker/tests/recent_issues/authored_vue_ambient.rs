//! The configured authored module owns an absent SFC's native types.

use super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use crate::batch::{BatchTypeChecker, BatchTypeCheckerOptions, TypeChecker};
use vize_carton::cstr;

const SHIM: &str = "declare module '*.vue' { export const marker: string; const C: new () => { $props: {} }; export default C; }\n";
const APP: &str = "<script setup lang=\"ts\">\nimport C, { marker } from '@/Absent.vue'\nconst invalid: number = marker\nvoid [C, invalid]\n</script>\n<template />\n";

#[test]
fn authored_vue_ambient_keeps_native_types_and_missing_negatives() {
    let Some(native) = resolve_test_tsgo_binary() else {
        return;
    };
    for allow_js in [false, true] {
        for (name, shim, excluded, expected) in [
            ("included", SHIM, false, 2322),
            ("missing", "", false, 2307),
            ("excluded", SHIM, true, 2307),
            (
                "augmentation",
                "export {}; declare module '*.vue' { export const marker: string; const C: unknown; export default C; }",
                false,
                2307,
            ),
            (
                "comment",
                "// declare module '*.vue' { export const marker: string; }\n",
                false,
                2307,
            ),
            (
                "external-import-equals",
                "import Vue = require('vue'); declare module '*.vue' { export const marker: string; const C: unknown; export default C; }",
                false,
                2307,
            ),
            (
                "export-assignment",
                "declare const value: unknown; export = value; declare module '*.vue' { export const marker: string; const C: unknown; export default C; }",
                false,
                2307,
            ),
        ] {
            let root = super::real_vue::create_project_case(
                cstr!("authored-vue-ambient-{name}-{allow_js}").as_str(),
                &[("src/App.vue", APP), ("src/shims.d.ts", shim)],
            );
            let config = cstr!(
                "{{\"compilerOptions\":{{\"strict\":true,\"target\":\"ES2022\",\"module\":\"ESNext\",\"moduleResolution\":\"bundler\",\"skipLibCheck\":true,\"allowJs\":{allow_js},\"paths\":{{\"@/*\":[\"src/*\"]}}}},\"include\":[\"src\"],\"exclude\":{}}}",
                if excluded {
                    "[\"src/shims.d.ts\"]"
                } else {
                    "[]"
                }
            );
            std::fs::write(root.join("tsconfig.json"), config.as_bytes()).unwrap();
            let actual = snapshot_project_diagnostics(&root).expect("actual native project result");
            eprintln!(
                "authored ambient native={} case={name}/{allow_js} actual={actual:?}",
                native.display()
            );
            assert_eq!(
                actual.iter().map(|(_, code, _)| *code).collect::<Vec<_>>(),
                vec![Some(expected)]
            );
            assert_eq!(actual[0].0.as_str(), "src/App.vue");
            let _ = std::fs::remove_dir_all(root);
        }
    }
}

#[test]
fn authored_vue_ambient_does_not_widen_present_sfc_or_companion_types() {
    let Some(native) = resolve_test_tsgo_binary() else {
        return;
    };
    for (name, app, extra_name, extra) in [
        (
            "sfc",
            "<script setup lang=\"ts\">import Child from '@/Child.vue'</script><template><Child count=\"wrong\" /></template>",
            "src/Child.vue",
            "<script setup lang=\"ts\">defineProps<{ count: number }>()</script><template />",
        ),
        (
            "companion",
            "<script setup lang=\"ts\">import { marker } from '@/Child.vue'; const invalid: string = marker; void invalid;</script><template />",
            "src/Child.vue.d.ts",
            "export declare const marker: number; export default class C { $props: {}; }",
        ),
    ] {
        let root = super::real_vue::create_project_case(
            cstr!("authored-vue-ambient-present-{name}").as_str(),
            &[
                ("src/App.vue", app),
                ("src/shims.d.ts", SHIM),
                (extra_name, extra),
            ],
        );
        std::fs::write(root.join("tsconfig.json"), r#"{"compilerOptions":{"strict":true,"module":"ESNext","moduleResolution":"bundler","skipLibCheck":true,"paths":{"@/*":["src/*"]}},"include":["src"]}"#).unwrap();
        let actual = snapshot_project_diagnostics(&root).expect("actual native project result");
        eprintln!(
            "authored ambient native={} present={name} actual={actual:?}",
            native.display()
        );
        assert_eq!(
            actual.iter().map(|(_, code, _)| *code).collect::<Vec<_>>(),
            vec![Some(2322)]
        );
        let _ = std::fs::remove_dir_all(root);
    }
}

#[test]
fn authored_vue_ambient_preserves_exact_module_identity_before_wildcards() {
    let Some(native) = resolve_test_tsgo_binary() else {
        return;
    };
    let app = "<script setup lang=\"ts\">import { marker } from '@/Exact.vue'; const value: 'wildcard' = marker; void value;</script><template />";
    let shim = "declare module '*.vue' { export const marker: 'wildcard'; }\ndeclare module '@/Exact.vue' { export const marker: 'literal'; }";
    let root = super::real_vue::create_project_case(
        "authored-vue-ambient-exact-identity",
        &[("src/App.vue", app), ("src/shims.d.ts", shim)],
    );
    std::fs::write(root.join("tsconfig.json"), r#"{"compilerOptions":{"strict":true,"target":"ES2022","module":"ESNext","moduleResolution":"bundler","skipLibCheck":true,"paths":{"@/*":["src/*"]}},"include":["src"]}"#).unwrap();
    let actual = snapshot_project_diagnostics(&root).expect("actual native project result");
    eprintln!(
        "authored ambient native={} exact module actual={actual:?}",
        native.display()
    );
    assert_eq!(
        actual,
        vec![(
            cstr!("src/App.vue"),
            Some(2322),
            cstr!("1:69:error Type '\"literal\"' is not assignable to type '\"wildcard\"'."),
        )]
    );
    let _ = std::fs::remove_dir_all(root);
}

#[test]
fn authored_vue_ambient_freshness_revokes_source_and_configuration_fallbacks() {
    let Some(native) = resolve_test_tsgo_binary() else {
        return;
    };
    let app = APP.replace("const invalid: number", "const invalid: string");
    let root = super::real_vue::create_project_case(
        "authored-vue-ambient-freshness",
        &[("src/App.vue", &app)],
    );
    let config = root.join("tsconfig.json");
    let included = r#"{"compilerOptions":{"strict":true,"module":"ESNext","moduleResolution":"bundler","skipLibCheck":true,"allowJs":true,"paths":{"@/*":["src/*"]}},"include":["src"]}"#;
    std::fs::write(&config, included).unwrap();
    let mut checker = BatchTypeChecker::with_options_and_corsa_path(
        &root,
        BatchTypeCheckerOptions {
            tsconfig_path: Some(config.clone()),
            ..Default::default()
        },
        Some(&native),
    )
    .unwrap();
    checker.scan_project().unwrap();
    let codes = |result: crate::batch::TypeCheckResult| {
        result
            .diagnostics
            .into_iter()
            .filter(|diagnostic| diagnostic.file.ends_with("src/App.vue"))
            .map(|diagnostic| diagnostic.code)
            .collect::<Vec<_>>()
    };
    assert_eq!(codes(checker.check_project().unwrap()), vec![Some(2307)]);
    let shim = root.join("src/shims.d.ts");
    std::fs::write(&shim, SHIM).unwrap();
    assert!(codes(checker.check_incremental(&[shim.clone()]).unwrap()).is_empty());
    std::fs::write(&shim, SHIM.replace("marker: string", "marker: number")).unwrap();
    assert_eq!(
        codes(checker.check_incremental(&[shim.clone()]).unwrap()),
        vec![Some(2322)]
    );
    std::fs::remove_file(&shim).unwrap();
    assert_eq!(
        codes(checker.check_incremental(&[shim.clone()]).unwrap()),
        vec![Some(2307)]
    );
    std::fs::write(&shim, SHIM).unwrap();
    assert!(codes(checker.check_incremental(&[shim.clone()]).unwrap()).is_empty());
    std::fs::write(
        &config,
        included.replace(
            "\"include\":[\"src\"]",
            "\"include\":[\"src\"],\"exclude\":[\"src/shims.d.ts\"]",
        ),
    )
    .unwrap();
    assert_eq!(
        codes(checker.check_incremental(&[config.clone()]).unwrap()),
        vec![Some(2307)]
    );
    std::fs::write(&config, included).unwrap();
    assert!(codes(checker.check_incremental(&[config]).unwrap()).is_empty());
    let physical = root.join("src/Absent.vue");
    std::fs::write(&physical, "<script lang=\"ts\">export const marker: number = 1; export default {}</script><template />").unwrap();
    assert_eq!(
        codes(checker.check_incremental(&[physical.clone()]).unwrap()),
        vec![Some(2322)]
    );
    std::fs::remove_file(&physical).unwrap();
    assert!(codes(checker.check_incremental(&[physical]).unwrap()).is_empty());
    drop(checker);
    let _ = std::fs::remove_dir_all(root);
}
