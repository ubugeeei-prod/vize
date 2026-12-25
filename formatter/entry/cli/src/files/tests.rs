use super::{FmtPattern, collect_files};
use crate::ignores::FmtIgnoreSet;
use std::{
    fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
use vize_shared_lib::{String, ToCompactString};

#[test]
fn absolute_glob_only_matches_requested_directory() {
    let root = unique_case_dir("absolute-glob");
    let input_dir = root.join("bench-input");
    let other_dir = root.join("other");
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(&input_dir).unwrap();
    fs::create_dir_all(&other_dir).unwrap();
    fs::write(input_dir.join("A.vue"), "<template><div/></template>").unwrap();
    fs::write(other_dir.join("B.vue"), "<template><div/></template>").unwrap();

    let pattern = input_dir.join("*.vue").to_string_lossy().into_owned();
    let files = collect_files(&[pattern], None);
    let _ = fs::remove_dir_all(&root);

    assert_eq!(files, vec![input_dir.join("A.vue")]);
}

#[test]
fn collect_files_skips_generated_vize_workspace() {
    let root = unique_case_dir("generated-vize");
    let src = root.join("src");
    let generated = root.join("node_modules/.vize/corsa-overlay/src");
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(&src).unwrap();
    fs::create_dir_all(&generated).unwrap();
    fs::write(src.join("App.vue"), "<template><div/></template>").unwrap();
    fs::write(generated.join("App.vue"), "<template><div/></template>").unwrap();

    let pattern = root.join("**/*.vue").to_string_lossy().into_owned();
    let files = collect_files(&[pattern], None);
    let _ = fs::remove_dir_all(&root);

    assert_eq!(files, vec![src.join("App.vue")]);
}

#[test]
fn collect_files_skips_vize_and_turbo_state_but_honors_an_explicit_root() {
    let root = unique_case_dir("tool-state");
    let src = root.join("src");
    let vize_state = root.join(".vize/patina/session");
    let turbo_state = root.join("packages/app/.turbo");
    let _ = fs::remove_dir_all(&root);
    for dir in [&src, &vize_state, &turbo_state] {
        fs::create_dir_all(dir).unwrap();
        fs::write(dir.join("App.vue"), "<template><div/></template>").unwrap();
    }

    let broad = collect_files(
        &[root.join("**/*.vue").to_string_lossy().into_owned()],
        None,
    );
    let explicit = collect_files(
        &[turbo_state.join("*.vue").to_string_lossy().into_owned()],
        None,
    );
    let _ = fs::remove_dir_all(&root);

    assert_eq!(broad, vec![src.join("App.vue")]);
    assert_eq!(explicit, vec![turbo_state.join("App.vue")]);
}

#[test]
fn directory_walk_collects_only_implemented_formats() {
    let root = unique_case_dir("format-targets");
    let src = root.join("src");
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(&src).unwrap();
    fs::write(src.join("App.vue"), "<template><div/></template>").unwrap();
    fs::write(src.join("config.js"), "export default {}").unwrap();
    fs::write(src.join("Panel.jsx"), "const Panel=()=> <div />").unwrap();
    fs::write(src.join("store.ts"), "export const count=0").unwrap();
    fs::write(src.join("Widget.tsx"), "const Widget=()=> <div />").unwrap();
    fs::write(src.join("types.d.ts"), "export type Widget = {}").unwrap();
    fs::write(src.join("package.json"), r#"{"name":"acme"}"#).unwrap();
    fs::write(src.join("config.yaml"), "a: 1\n").unwrap();
    fs::write(src.join("notes.md"), "# notes").unwrap();

    let pattern = root.to_string_lossy().into_owned();
    let files = collect_files(&[pattern], None);
    let _ = fs::remove_dir_all(&root);

    assert_eq!(
        files,
        vec![
            src.join("App.vue"),
            src.join("Panel.jsx"),
            src.join("Widget.tsx"),
            src.join("config.js"),
            src.join("package.json"),
            src.join("store.ts"),
            src.join("types.d.ts"),
        ]
    );
}

#[test]
fn explicit_document_inputs_remain_available_for_unsupported_format_errors() {
    let root = unique_case_dir("explicit-document-inputs");
    let src = root.join("src");
    let markdown = src.join("notes.md");
    let yaml = src.join("config.yaml");
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(&src).unwrap();
    fs::write(&markdown, "# notes").unwrap();
    fs::write(&yaml, "a: 1\n").unwrap();

    let explicit_files = collect_files(
        &[
            markdown.to_string_lossy().into_owned(),
            yaml.to_string_lossy().into_owned(),
        ],
        None,
    );
    let explicit_glob = collect_files(&[src.join("*.md").to_string_lossy().into_owned()], None);
    let _ = fs::remove_dir_all(&root);

    assert_eq!(explicit_files, vec![yaml, markdown.clone()]);
    assert_eq!(explicit_glob, vec![markdown]);
}

#[test]
fn collect_files_applies_entry_ignores() {
    let root = unique_case_dir("entry-ignores");
    let src = root.join("src");
    let nested_node_modules = root.join("scripts/node_modules/chalk/source");
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(&src).unwrap();
    fs::create_dir_all(&nested_node_modules).unwrap();
    fs::write(src.join("App.vue"), "<template><div /></template>").unwrap();
    fs::write(src.join("Ignored.vue"), "<template><div /></template>").unwrap();
    fs::write(
        nested_node_modules.join("index.d.ts"),
        "export declare const chalk: string",
    )
    .unwrap();

    let ignore_set = FmtIgnoreSet::new(
        &[
            vize_cli_shared::config::ConfigEntryIgnore {
                base_path: None,
                pattern: "src/Ignored.vue".into(),
            },
            vize_cli_shared::config::ConfigEntryIgnore {
                base_path: None,
                pattern: "node_modules/**".into(),
            },
        ],
        &root,
    );
    let pattern = root.to_string_lossy().into_owned();
    let files = collect_files(&[pattern], ignore_set.as_ref());
    let explicit = collect_files(
        &[src.join("Ignored.vue").to_string_lossy().into_owned()],
        ignore_set.as_ref(),
    );
    let _ = fs::remove_dir_all(&root);

    assert_eq!(files, vec![src.join("App.vue")]);
    assert!(explicit.is_empty());
}

#[test]
fn relative_glob_does_not_match_every_vue_file() {
    let cwd = std::env::current_dir().unwrap();
    let pattern = FmtPattern::new(".x/benchmarks/scripts/__in__/*.vue", &cwd).unwrap();

    assert!(pattern.matches(Path::new(
        "./.x/benchmarks/scripts/__in__/Component0000.vue"
    )));
    assert!(!pattern.matches(Path::new("./examples/cli/src/App.vue")));
}

fn unique_case_dir(name: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let mut dir_name = String::from(name);
    dir_name.push('-');
    let pid = std::process::id().to_compact_string();
    dir_name.push_str(pid.as_str());
    dir_name.push('-');
    let nanos = nanos.to_compact_string();
    dir_name.push_str(nanos.as_str());
    std::env::current_dir()
        .unwrap()
        .join("target")
        .join("vize-tests")
        .join("fmt")
        .join(dir_name.as_str())
}

#[test]
fn globs_sharing_a_root_select_their_union_in_one_walk() {
    let root = unique_case_dir("shared-walk");
    let nested = root.join("src").join("nested");
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(&nested).unwrap();
    for file in ["A.vue", "b.ts", "c.css.map", "d.json"] {
        fs::write(nested.join(file), "{}").unwrap();
    }
    fs::create_dir_all(nested.join("Dir.vue")).unwrap();

    let patterns = ["**/*.vue", "**/*.ts", "src/**/*.json", "**/*.ts"]
        .map(|glob| root.join(glob).to_string_lossy().into_owned());
    let files = collect_files(&patterns, None);
    let _ = fs::remove_dir_all(&root);

    assert_eq!(
        files,
        vec![
            nested.join("A.vue"),
            nested.join("b.ts"),
            nested.join("d.json")
        ]
    );
}
