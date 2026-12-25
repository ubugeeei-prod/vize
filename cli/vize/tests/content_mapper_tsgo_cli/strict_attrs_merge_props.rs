//! `$attrs` passed to Vue's `mergeProps` forwards every attribute under
//! `strictComponentAttrs` through the Content Mapper host too, while a
//! foreign `mergeProps` and an attribute the root does not declare stay
//! reported.

use std::{fs, path::PathBuf};

use super::{TSGO_ENV, check_project, install_mapper_manifest, install_vue_package, output_text};

macro_rules! fixture {
    ($path:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/strict-attrs-merge-props/",
            $path
        ))
    };
}

/// The host's error lines for `Foo` (the forwarding component) used by `App`,
/// up to the type the host prints, which spells its own helper names.
fn host_errors(
    prefix: &str,
    foo: &str,
    app: &str,
) -> Option<(Vec<String>, vize_shared_lib::String)> {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper conformance: {TSGO_ENV} is not set");
        return None;
    };
    assert!(tsgo.is_file(), "{TSGO_ENV} is not a file");
    let cases_root = super::workspace_root().join("target/vize-tests/tests");
    fs::create_dir_all(&cases_root).unwrap();
    let project = tempfile::Builder::new()
        .prefix(prefix)
        .tempdir_in(cases_root)
        .unwrap();
    install_mapper_manifest(project.path());
    install_vue_package(project.path());
    for (name, source) in [
        ("tsconfig.json", fixture!("tsconfig.json.txt")),
        ("merge.ts", fixture!("merge.ts.txt")),
        ("Bar.vue", fixture!("Bar.vue.txt")),
        ("Foo.vue", foo),
        ("App.vue", app),
    ] {
        fs::write(project.path().join(name), source).unwrap();
    }
    let output = check_project(&tsgo, project.path(), "tsconfig.json");
    let errors = std::str::from_utf8(&output.stdout)
        .unwrap()
        .lines()
        .filter(|line| line.contains(": error TS"))
        .map(|line| {
            line.split_once(" does not exist in type ")
                .map_or(line, |(head, _)| head)
                .to_owned()
        })
        .collect::<Vec<_>>();
    Some((errors, output_text(&output)))
}

fn undeclared(name: &str) -> Vec<String> {
    vec![format!(
        "App.vue(6,8): error TS2353: Object literal may only specify known properties, and '\"{name}\"'"
    )]
}

#[test]
fn standard_tsgo_forwards_attrs_merged_by_vue_merge_props() {
    let merge_props = fixture!("MergeProps.vue.txt");
    let attribute = fixture!("Attribute.vue.txt");
    for (name, foo, app, expected) in [
        ("merge-props", merge_props, attribute, Vec::new()),
        (
            "unknown-attribute",
            merge_props,
            fixture!("UnknownAttribute.vue.txt"),
            undeclared("nope"),
        ),
        (
            "aliased-merge-props",
            fixture!("AliasedMergeProps.vue.txt"),
            attribute,
            Vec::new(),
        ),
        (
            "foreign-merge-props",
            fixture!("ForeignMergeProps.vue.txt"),
            attribute,
            undeclared("disabled"),
        ),
    ] {
        let Some((errors, output)) =
            host_errors(&format!("strict-attrs-merge-props-{name}-"), foo, app)
        else {
            return;
        };
        assert_eq!(errors, expected, "{name}\n{output}");
    }
}
