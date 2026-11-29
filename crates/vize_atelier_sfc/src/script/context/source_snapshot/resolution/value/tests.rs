use std::{fs, path::Path};

use crate::script::context::source_snapshot::TypeSourceSnapshot;

fn write(root: &Path, name: &str, source: &str) {
    let path = root.join(name);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, source).unwrap();
}

#[test]
fn type_and_value_routes_keep_their_distinct_positive_and_negative_cells() {
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path().canonicalize().unwrap();
    write(
        &root,
        "Layout.vue",
        include_str!(
            "../../../../../../../../tests/_fixtures/differential/compiler/type-and-value-imports-13976/Layout.vue.txt"
        ),
    );
    write(
        &root,
        "tools.js",
        include_str!(
            "../../../../../../../../tests/_fixtures/differential/compiler/type-and-value-imports-13976/tools.js.txt"
        ),
    );
    write(
        &root,
        "tools.d.ts",
        include_str!(
            "../../../../../../../../tests/_fixtures/differential/compiler/type-and-value-imports-13976/tools.d.ts.txt"
        ),
    );
    write(
        &root,
        "only.d.ts",
        "export declare const factory: () => null",
    );
    for value_first in [false, true] {
        let snapshot = TypeSourceSnapshot::default();
        let importer = root.join("Layout.vue");
        let value = || snapshot.resolve_value_import(&importer, "./tools.js");
        let types = || snapshot.resolve_import(&importer, "./tools.js");
        if value_first {
            assert_eq!(value(), Some(root.join("tools.js")));
            assert_eq!(types(), Some(root.join("tools.d.ts")));
        } else {
            assert_eq!(types(), Some(root.join("tools.d.ts")));
            assert_eq!(value(), Some(root.join("tools.js")));
        }
        assert_eq!(snapshot.resolve_value_import(&importer, "./only.js"), None);
        assert_eq!(
            snapshot.resolve_import(&importer, "./only.js"),
            Some(root.join("only.d.ts"))
        );
        assert_eq!(snapshot.resolutions.lock().unwrap().len(), 4);
    }
}

#[test]
fn runtime_exports_and_dependency_hops_do_not_change_type_resolution() {
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path().canonicalize().unwrap();
    write(
        &root,
        "node_modules/a/package.json",
        r#"{"exports":{"types":"./types.d.ts","import":"./index.js"}}"#,
    );
    write(&root, "node_modules/a/types.d.ts", "export type T = number");
    write(&root, "node_modules/a/index.js", "export const value = 1");
    write(
        &root,
        "node_modules/a/node_modules/b/package.json",
        r#"{"main":"./index.js"}"#,
    );
    write(
        &root,
        "node_modules/a/node_modules/b/index.js",
        "export const value = 2",
    );
    let snapshot = TypeSourceSnapshot::default();
    let importer = root.join("App.vue");
    let a = root.join("node_modules/a/index.js");
    assert_eq!(
        snapshot.resolve_value_import(&importer, "a"),
        Some(a.clone())
    );
    assert_eq!(
        snapshot.resolve_import(&importer, "a"),
        Some(root.join("node_modules/a/types.d.ts"))
    );
    assert_eq!(
        snapshot.resolve_value_import(&a, "b"),
        Some(root.join("node_modules/a/node_modules/b/index.js"))
    );
    assert_eq!(snapshot.resolve_import(&a, "b"), None);
}

#[test]
fn excluded_unproven_or_browser_dependent_implementations_do_not_establish_identity() {
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path().canonicalize().unwrap();
    for (name, manifest) in [
        ("blocked", r#"{"exports":{".":null}}"#),
        ("types-only", r#"{"exports":{"types":"./index.d.ts"}}"#),
        (
            "browser",
            r#"{"main":"./index.js","browser":"./wrapper.js"}"#,
        ),
        (
            "browser-export",
            r#"{"exports":{"browser":"./wrapper.js","import":"./index.js"}}"#,
        ),
        (
            "nested-environment",
            r#"{"exports":{"import":{"node":"./wrapper.js","default":"./index.js"}}}"#,
        ),
    ] {
        write(
            &root,
            &format!("node_modules/{name}/package.json"),
            manifest,
        );
        write(
            &root,
            &format!("node_modules/{name}/index.js"),
            "export const value = 1",
        );
        write(
            &root,
            &format!("node_modules/{name}/index.d.ts"),
            "export declare const value: 1",
        );
    }
    let snapshot = TypeSourceSnapshot::default();
    let importer = root.join("App.vue");
    for name in [
        "blocked",
        "types-only",
        "browser",
        "browser-export",
        "nested-environment",
    ] {
        assert_eq!(
            snapshot.resolve_value_import(&importer, name),
            None,
            "{name}"
        );
    }
}

#[test]
fn legacy_entries_require_one_proven_target_for_both_runtime_hosts() {
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path().canonicalize().unwrap();
    for (name, manifest, expected) in [
        (
            "divergent",
            r#"{"module":"./factory.mjs","main":"./wrapper.cjs"}"#,
            None,
        ),
        ("module-only", r#"{"module":"./factory.mjs"}"#, None),
        ("missing-main", r#"{"main":"./missing.js"}"#, None),
        (
            "same",
            r#"{"module":"./factory.mjs","main":"./factory.mjs"}"#,
            Some("factory.mjs"),
        ),
        (
            "main-only",
            r#"{"main":"./factory.mjs"}"#,
            Some("factory.mjs"),
        ),
        (
            "module-index",
            r#"{"module":"./index.js"}"#,
            Some("index.js"),
        ),
        ("default-index", "{}", Some("index.js")),
    ] {
        let package = format!("node_modules/{name}");
        write(&root, &format!("{package}/package.json"), manifest);
        write(
            &root,
            &format!("{package}/factory.mjs"),
            "export { ref as makeRef } from 'vue'",
        );
        write(
            &root,
            &format!("{package}/wrapper.cjs"),
            "exports.makeRef = () => ({})",
        );
        write(
            &root,
            &format!("{package}/index.js"),
            "export const makeRef = () => ({})",
        );
        write(
            &root,
            &format!("{package}/missing.ts"),
            "export { ref as makeRef } from 'vue'",
        );
        assert_eq!(
            TypeSourceSnapshot::default().resolve_value_import(&root.join("App.vue"), name),
            expected.map(|file| root.join(&package).join(file)),
            "{name}"
        );
    }
}

#[test]
fn generated_candidates_never_turn_declarations_into_implementations() {
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path().canonicalize().unwrap();
    for file in ["tools.d.ts", "tools.d.mts", "tools.d.cts"] {
        write(&root, file, "export { ref as makeRef } from 'vue'");
    }
    write(&root, "factory.ts", "export const value = 1");
    write(&root, "folder/index.ts", "export const value = 1");
    let snapshot = TypeSourceSnapshot::default();
    let importer = root.join("App.vue");
    for specifier in [
        "./tools.d",
        "./tools.d.js",
        "./tools.d.mjs",
        "./tools.d.cjs",
        "./tools.d.ts",
        "./tools.d.mts",
        "./tools.d.cts",
    ] {
        assert_eq!(
            snapshot.resolve_value_import(&importer, specifier),
            None,
            "{specifier}"
        );
    }
    for (specifier, expected) in [
        ("./factory", "factory.ts"),
        ("./factory.js", "factory.ts"),
        ("./folder", "folder/index.ts"),
    ] {
        assert_eq!(
            snapshot.resolve_value_import(&importer, specifier),
            Some(root.join(expected)),
            "{specifier}"
        );
    }
}

#[test]
fn custom_require_and_types_cannot_override_the_esm_value_route() {
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path().canonicalize().unwrap();
    write(
        &root,
        "tsconfig.json",
        r#"{"compilerOptions":{"moduleResolution":"bundler","customConditions":["require","types"]}}"#,
    );
    write(
        &root,
        "node_modules/a/package.json",
        r#"{"exports":{"require":"./wrapper.js","types":"./index.d.ts","import":"./index.js"}}"#,
    );
    write(&root, "node_modules/a/wrapper.js", "export const value = 1");
    write(&root, "node_modules/a/index.js", "export const value = 2");
    write(
        &root,
        "node_modules/a/index.d.ts",
        "export declare const value: 3",
    );
    assert_eq!(
        TypeSourceSnapshot::default().resolve_value_import(&root.join("App.vue"), "a"),
        Some(root.join("node_modules/a/index.js")),
    );
}

#[test]
fn package_entries_require_the_selected_runtime_file_to_exist() {
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path().canonicalize().unwrap();
    for extension in ["js", "mjs", "cjs"] {
        let source = match extension {
            "mjs" => "mts",
            "cjs" => "cts",
            _ => "ts",
        };
        let package = format!("node_modules/p-{extension}");
        write(
            &root,
            &format!("{package}/package.json"),
            &format!(
                r#"{{"exports":{{"./missing":"./missing.{extension}","./present":"./present.{extension}"}}}}"#
            ),
        );
        write(
            &root,
            &format!("{package}/missing.{source}"),
            "export const value = 1",
        );
        write(
            &root,
            &format!("{package}/present.{extension}"),
            "export const value = 2",
        );
        let snapshot = TypeSourceSnapshot::default();
        let importer = root.join("App.vue");
        assert_eq!(
            snapshot.resolve_value_import(&importer, &format!("p-{extension}/missing")),
            None
        );
        assert_eq!(
            snapshot.resolve_value_import(&importer, &format!("p-{extension}/present")),
            Some(root.join(&package).join(format!("present.{extension}")))
        );
        let legacy = format!("node_modules/legacy-{extension}");
        write(&root, &format!("{legacy}/package.json"), "{}");
        write(
            &root,
            &format!("{legacy}/missing.{source}"),
            "export const value = 1",
        );
        assert_eq!(
            snapshot.resolve_value_import(
                &importer,
                &format!("legacy-{extension}/missing.{extension}")
            ),
            None
        );
    }
}

#[test]
fn runtime_routes_do_not_inherit_type_resolver_missing_file_fallbacks() {
    for exports in [
        r#"{"import":"./missing.js","default":"./factory.js"}"#,
        r#"["./missing.js","./factory.js"]"#,
        r#"{".":"./factory.js","import":"./factory.js"}"#,
    ] {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path().canonicalize().unwrap();
        write(
            &root,
            "node_modules/a/package.json",
            &format!(r#"{{"exports":{exports}}}"#),
        );
        write(&root, "node_modules/a/factory.js", "export const value = 1");
        assert_eq!(
            TypeSourceSnapshot::default().resolve_value_import(&root.join("App.vue"), "a"),
            None,
            "{exports}"
        );
    }
}

#[test]
fn javascript_and_project_source_importers_keep_lookup_order_independent_authority() {
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path().canonicalize().unwrap();
    write(&root, "index.js", "export { value } from './missing.js'");
    write(&root, "missing.ts", "export const value = 1");
    write(&root, "present.js", "export const value = 2");
    for javascript_first in [false, true] {
        let snapshot = TypeSourceSnapshot::default();
        let javascript = || snapshot.resolve_value_import(&root.join("index.js"), "./missing.js");
        let project_source =
            || snapshot.resolve_value_import(&root.join("Source.ts"), "./missing.js");
        if javascript_first {
            assert_eq!(javascript(), None);
            assert_eq!(project_source(), Some(root.join("missing.ts")));
        } else {
            assert_eq!(project_source(), Some(root.join("missing.ts")));
            assert_eq!(javascript(), None);
        }
        assert_eq!(javascript(), None);
        assert_eq!(project_source(), Some(root.join("missing.ts")));
        assert_eq!(
            snapshot.resolve_value_import(&root.join("index.js"), "./present.js"),
            Some(root.join("present.js"))
        );
    }
    write(
        &root,
        "node_modules/typed/package.json",
        r#"{"exports":"./index.ts"}"#,
    );
    write(
        &root,
        "node_modules/typed/index.ts",
        "export const value = 1",
    );
    assert_eq!(
        TypeSourceSnapshot::default().resolve_value_import(&root.join("App.vue"), "typed"),
        None
    );
}
