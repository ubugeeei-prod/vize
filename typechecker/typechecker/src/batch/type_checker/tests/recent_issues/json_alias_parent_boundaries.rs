//! Parent captures must select authored JSON targets in their original order.

use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use vize_carton::cstr;

const PROJECT: &str = "outer/inner/project";
const MANIFEST: &str = r#"{"type":"module","projectMarker":"project"}"#;

fn check_case(name: &str, paths: &str, source: &str, files: &[(&str, &str)]) {
    let config = cstr!(
        r#"{{"compilerOptions":{{"strict":true,"target":"ES2022","module":"ESNext","moduleResolution":"bundler","noEmit":true,"skipLibCheck":true,"resolveJsonModule":true,"types":[],"paths":{paths}}},"include":["src/**/*.vue"]}}"#
    );
    let mut files = files.to_vec();
    files.extend([
        ("outer/inner/project/package.json", MANIFEST),
        ("outer/inner/project/tsconfig.json", config.as_str()),
        ("outer/inner/project/src/App.vue", source),
    ]);
    let base = super::real_vue::create_project_case(name, &files);
    let actual = snapshot_project_diagnostics(&base.join(PROJECT)).expect("native diagnostics");
    let _ = std::fs::remove_dir_all(base);
    assert_eq!(actual, vec![], "{name}: {actual:#?}");
}

#[test]
fn external_json_precedes_project_manifest_for_two_parent_capture() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    check_case(
        "json-parent-external-first",
        r#"{"data/*":["./*","./nested/sub/*"]}"#,
        "<script setup lang=\"ts\">\nimport { outerMarker } from 'data/../../package.json';\nconst value: number = outerMarker;\nvoid value;\n</script>\n<template />\n",
        &[("outer/package.json", r#"{"outerMarker":17}"#)],
    );
}

#[test]
fn missing_external_json_tries_the_next_parent_depth_before_root() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    check_case(
        "json-parent-second-depth",
        r#"{"data/*":["./*","./nested/*","./nested/sub/*"]}"#,
        "<script setup lang=\"ts\">\nimport { innerMarker } from 'data/../../package.json';\nconst value: boolean = innerMarker;\nvoid value;\n</script>\n<template />\n",
        &[("outer/inner/package.json", r#"{"innerMarker":true}"#)],
    );
}

#[test]
fn missing_external_json_falls_back_to_the_authored_project_manifest() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    check_case(
        "json-parent-root-fallback",
        r#"{"data/*":["./*","./nested/*","./nested/sub/*"]}"#,
        "<script setup lang=\"ts\">\nimport { projectMarker } from 'data/../../package.json';\nconst value: string = projectMarker;\nvoid value;\n</script>\n<template />\n",
        &[],
    );
}

#[test]
fn mixed_depth_target_keeps_its_external_json_priority() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    check_case(
        "json-parent-mixed-depth",
        r#"{"data/*":["./a/*","./nested/sub/*"]}"#,
        "<script setup lang=\"ts\">\nimport { innerMarker } from 'data/../../package.json';\nconst value: boolean = innerMarker;\nvoid value;\n</script>\n<template />\n",
        &[("outer/inner/package.json", r#"{"innerMarker":true}"#)],
    );
}

#[test]
fn triple_parent_capture_keeps_the_external_json_before_project_root() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    check_case(
        "json-parent-triple-depth",
        r#"{"data/*":["./*","./nested/sub/deep/*"]}"#,
        "<script setup lang=\"ts\">\nimport { baseMarker } from 'data/../../../package.json';\nconst value: number = baseMarker;\nvoid value;\n</script>\n<template />\n",
        &[("package.json", r#"{"type":"module","baseMarker":23}"#)],
    );
}

#[test]
fn exact_alias_keeps_priority_over_parent_capture_control_guard() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    check_case(
        "json-parent-exact-authority",
        r#"{"data/*":["./*","./nested/sub/*"],"data/../../package.json":["./explicit.json"]}"#,
        "<script setup lang=\"ts\">\nimport { explicitMarker } from 'data/../../package.json';\nconst value: boolean = explicitMarker;\nvoid value;\n</script>\n<template />\n",
        &[
            ("outer/package.json", r#"{"outerMarker":17}"#),
            (
                "outer/inner/project/explicit.json",
                r#"{"explicitMarker":true}"#,
            ),
        ],
    );
}

#[test]
fn more_specific_alias_keeps_priority_over_parent_capture_control_guard() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    check_case(
        "json-parent-specific-authority",
        r#"{"data/*":["./*","./nested/sub/*"],"data/../../*":["./specific/*"]}"#,
        "<script setup lang=\"ts\">\nimport { specificMarker } from 'data/../../package.json';\nconst value: string = specificMarker;\nvoid value;\n</script>\n<template />\n",
        &[
            ("outer/package.json", r#"{"outerMarker":17}"#),
            (
                "outer/inner/project/specific/package.json",
                r#"{"specificMarker":"specific"}"#,
            ),
        ],
    );
}

#[test]
fn external_json_marker_keeps_its_number_type() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let base = super::real_vue::create_project_case(
        "json-parent-external-type-negative",
        &[
            ("outer/package.json", r#"{"outerMarker":17}"#),
            ("outer/inner/project/package.json", MANIFEST),
            (
                "outer/inner/project/tsconfig.json",
                r#"{"compilerOptions":{"strict":true,"target":"ES2022","module":"ESNext","moduleResolution":"bundler","noEmit":true,"skipLibCheck":true,"resolveJsonModule":true,"types":[],"paths":{"data/*":["./*","./nested/sub/*"]}},"include":["src/**/*.vue"]}"#,
            ),
            (
                "outer/inner/project/src/App.vue",
                "<script setup lang=\"ts\">\nimport { outerMarker } from 'data/../../package.json';\nconst wrong: string = outerMarker;\nvoid wrong;\n</script>\n<template />\n",
            ),
        ],
    );
    let actual = snapshot_project_diagnostics(&base.join(PROJECT)).expect("native diagnostics");
    let _ = std::fs::remove_dir_all(base);
    assert_eq!(
        actual,
        vec![(
            cstr!("src/App.vue"),
            Some(2322),
            cstr!("3:7:error Type 'number' is not assignable to type 'string'."),
        )]
    );
}
