#![expect(clippy::disallowed_methods, reason = "fixtures use std strings")]
use super::{
    LintIgnoreSet, base_dir_from_lint_pattern, collect_default_lint_files,
    collect_lint_file_collection,
};
use std::fs;

#[test]
fn root_level_glob_base_dir_is_current_directory() {
    assert_eq!(
        base_dir_from_lint_pattern("foo*.vue"),
        std::path::PathBuf::from(".")
    );
    assert_eq!(
        base_dir_from_lint_pattern("*.vue"),
        std::path::PathBuf::from(".")
    );
    assert_eq!(
        base_dir_from_lint_pattern("src/foo*.vue"),
        std::path::PathBuf::from("src")
    );
}

#[test]
fn windows_absolute_glob_base_dir_uses_parent_directory() {
    assert_eq!(
        base_dir_from_lint_pattern(r"C:\work\src\foo*.vue"),
        std::path::PathBuf::from("C:/work/src")
    );
    assert_eq!(
        base_dir_from_lint_pattern(r"C:\*.vue"),
        std::path::PathBuf::from("C:/")
    );
}

#[test]
fn collection_includes_vue_html_scripts_and_jsx() {
    let dir = tempfile::tempdir().unwrap();
    let src = dir.path().join("src");
    fs::create_dir_all(&src).unwrap();
    fs::write(src.join("App.vue"), "").unwrap();
    fs::write(src.join("index.html"), "").unwrap();
    fs::write(src.join("config.js"), "").unwrap();
    fs::write(src.join("store.ts"), "").unwrap();
    fs::write(src.join("Panel.jsx"), "").unwrap();
    fs::write(src.join("Widget.tsx"), "").unwrap();
    fs::write(src.join("notes.md"), "").unwrap();

    let files = collect_lint_file_collection(&[src.display().to_string().into()], None).files;

    assert_eq!(
        files,
        vec![
            src.join("App.vue"),
            src.join("Panel.jsx"),
            src.join("Widget.tsx"),
            src.join("config.js"),
            src.join("index.html"),
            src.join("store.ts")
        ]
    );
}

#[test]
fn collection_applies_config_ignores_and_nested_node_modules() {
    let dir = tempfile::tempdir().unwrap();
    let src = dir.path().join("src");
    let scripts_dep = dir.path().join("scripts/node_modules/chalk/source");
    fs::create_dir_all(&src).unwrap();
    fs::create_dir_all(&scripts_dep).unwrap();
    fs::write(src.join("App.vue"), "").unwrap();
    fs::write(src.join("Generated.vue"), "").unwrap();
    fs::write(scripts_dep.join("index.d.ts"), "").unwrap();

    let ignore_set = LintIgnoreSet::new(
        &[
            vize_cli_shared::config::ConfigEntryIgnore {
                base_path: None,
                pattern: "src/Generated.vue".into(),
            },
            vize_cli_shared::config::ConfigEntryIgnore {
                base_path: None,
                pattern: "node_modules/**".into(),
            },
        ],
        dir.path(),
    );
    let files = collect_lint_file_collection(
        &[dir.path().display().to_string().into()],
        ignore_set.as_ref(),
    )
    .files;

    assert_eq!(files, vec![src.join("App.vue")]);
}

#[test]
fn recursive_globs_include_dot_directories() {
    let dir = tempfile::tempdir().unwrap();
    let docs = dir.path().join("docs/.vitepress/components");
    fs::create_dir_all(&docs).unwrap();
    let download_page = docs.join("DownloadPage.vue");
    fs::write(&download_page, "").unwrap();

    let files = collect_lint_file_collection(
        &[dir.path().join("**/*.vue").display().to_string().into()],
        None,
    )
    .files;

    assert_eq!(files, vec![download_page]);
}

#[test]
fn default_collection_matches_the_extension_glob_union_in_one_walk() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let included = [
        root.join("App.vue"),
        root.join("docs/.vitepress/theme.jsx"),
        root.join("src/main.ts"),
    ];
    let excluded = [
        root.join("README.md"),
        root.join("node_modules/vue/index.ts"),
        root.join(".vize/canon/cache.vue"),
    ];
    for file in included.iter().chain(&excluded) {
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, "").unwrap();
    }

    let patterns = super::super::patterns::LINT_DEFAULT_PATTERNS
        .iter()
        .map(|pattern| {
            root.join(pattern.strip_prefix("./").unwrap_or(pattern))
                .display()
                .to_string()
                .into()
        })
        .collect::<Vec<_>>();
    let glob_union = collect_lint_file_collection(&patterns, None).files;

    assert_eq!(collect_default_lint_files(root, None), glob_union);
    assert_eq!(glob_union, included);
}

#[cfg(unix)]
#[test]
fn walks_select_links_to_files_but_not_lintable_named_directories() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let src = root.join("src");
    fs::create_dir_all(src.join("Folder.vue")).unwrap();
    fs::create_dir_all(root.join("shared/Target.vue")).unwrap();
    fs::write(src.join("App.vue"), "").unwrap();
    fs::write(src.join("Folder.vue/inner.ts"), "").unwrap();
    fs::write(root.join("shared/Real.vue"), "").unwrap();
    std::os::unix::fs::symlink(root.join("shared/Real.vue"), src.join("Linked.vue")).unwrap();
    std::os::unix::fs::symlink(root.join("shared/Target.vue"), src.join("LinkedDir.vue")).unwrap();
    std::os::unix::fs::symlink(root.join("shared/Missing.vue"), src.join("Dangling.vue")).unwrap();

    let walked = collect_lint_file_collection(&[src.display().to_string().into()], None).files;
    let globbed =
        collect_lint_file_collection(&[src.join("**/*.vue").display().to_string().into()], None)
            .files;

    assert_eq!(
        walked,
        vec![
            src.join("App.vue"),
            src.join("Folder.vue/inner.ts"),
            src.join("Linked.vue")
        ]
    );
    assert_eq!(globbed, vec![src.join("App.vue"), src.join("Linked.vue")]);
}

#[test]
fn broad_discovery_skips_git_dependency_and_generated_trees_without_gitignore() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let source = root.join("src/App.vue");
    let dot_source = root.join("docs/.vitepress/Download.vue");
    let git_cache = root.join(".git/worktrees/linked/vize/canon/projects/cache.vue");
    let dependency = root.join("node_modules/vue/index.ts");
    let nested_dependency = root.join("packages/app/node_modules/vue/index.ts");
    let generated = root.join(".vize/canon/projects/cache.vue");
    let turbo_state = root.join("packages/app/.turbo/cache/state.ts");
    for file in [
        &source,
        &dot_source,
        &git_cache,
        &dependency,
        &nested_dependency,
        &generated,
        &turbo_state,
    ] {
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, "").unwrap();
    }

    let files = collect_lint_file_collection(
        &[
            root.join("**/*.vue").display().to_string().into(),
            root.join("**/*.ts").display().to_string().into(),
        ],
        None,
    )
    .files;

    assert_eq!(files, vec![dot_source, source]);
}

#[test]
fn explicit_inputs_can_select_files_under_normally_excluded_directories() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    for excluded in [".vize", ".turbo", "node_modules"] {
        let file = root.join(excluded).join("probe.vue");
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(&file, "").unwrap();

        for pattern in [
            file.display().to_string(),
            file.parent().unwrap().display().to_string(),
            root.join(vize_shared_lib::cstr!("**/{excluded}/*.vue").as_str())
                .display()
                .to_string(),
        ] {
            let collection = collect_lint_file_collection(&[pattern.into()], None);
            assert_eq!(collection.files, vec![file.clone()], "{excluded}");
            assert!(collection.unmatched_patterns.is_empty(), "{excluded}");
        }
    }
}

#[test]
fn git_metadata_is_excluded_from_literal_directory_and_glob_inputs() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let file = root.join(".git/worktrees/cache/probe.vue");
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    fs::write(&file, "").unwrap();
    for input in [
        file.display().to_string(),
        root.join(".git").display().to_string(),
        root.join("**/*.vue").display().to_string(),
        root.join("**/.git/**/*.vue").display().to_string(),
    ] {
        assert!(
            collect_lint_file_collection(&[input.into()], None)
                .files
                .is_empty()
        );
    }
}

#[test]
fn excluded_name_in_project_path_does_not_enable_nested_dependencies() {
    let dir = tempfile::tempdir().unwrap();
    let project = dir.path().join("node_modules/project");
    let source = project.join("src/App.vue");
    let dependency = project.join("node_modules/vue/index.vue");
    for file in [&source, &dependency] {
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, "").unwrap();
    }

    let files = collect_lint_file_collection(
        &[project.join("**/*.vue").display().to_string().into()],
        None,
    )
    .files;

    assert_eq!(files, vec![source]);
}

#[test]
fn collection_reports_each_pattern_with_no_lintable_matches() {
    let dir = tempfile::tempdir().unwrap();
    let src = dir.path().join("src");
    fs::create_dir_all(&src).unwrap();
    let script = src.join("b.ts");
    fs::write(&script, "export const x = 1;\n").unwrap();

    let collection = collect_lint_file_collection(
        &[
            dir.path().join("src/**/*.ts").display().to_string().into(),
            dir.path()
                .join("src/**/*.{vue,ts}")
                .display()
                .to_string()
                .into(),
            dir.path().join("src/**/*.vue").display().to_string().into(),
        ],
        None,
    );

    assert_eq!(collection.files, vec![script]);
    assert_eq!(
        collection.unmatched_patterns,
        vec![
            vize_shared_lib::String::from(
                dir.path().join("src/**/*.{vue,ts}").display().to_string()
            ),
            vize_shared_lib::String::from(dir.path().join("src/**/*.vue").display().to_string())
        ]
    );
}

#[test]
fn collection_does_not_report_overlapping_patterns_as_empty() {
    let dir = tempfile::tempdir().unwrap();
    let src = dir.path().join("src");
    fs::create_dir_all(&src).unwrap();
    let script = src.join("b.ts");
    fs::write(&script, "export const x = 1;\n").unwrap();

    let collection = collect_lint_file_collection(
        &[
            src.display().to_string().into(),
            dir.path().join("src/**/*.ts").display().to_string().into(),
        ],
        None,
    );

    assert_eq!(collection.files, vec![script]);
    assert_eq!(
        collection.unmatched_patterns,
        Vec::<vize_shared_lib::String>::new()
    );
}

#[test]
fn collection_reports_ignored_explicit_files_apart_from_unmatched_patterns() {
    let dir = tempfile::tempdir().unwrap();
    let src = dir.path().join("src");
    fs::create_dir_all(&src).unwrap();
    fs::write(src.join("Generated.vue"), "").unwrap();

    let ignore_set = LintIgnoreSet::new(
        &[vize_cli_shared::config::ConfigEntryIgnore {
            base_path: None,
            pattern: "src/Generated.vue".into(),
        }],
        dir.path(),
    );
    let pattern = src.join("Generated.vue").display().to_string();
    let collection = collect_lint_file_collection(&[pattern.clone().into()], ignore_set.as_ref());

    assert_eq!(collection.files, Vec::<std::path::PathBuf>::new());
    assert_eq!(
        collection.unmatched_patterns,
        Vec::<vize_shared_lib::String>::new()
    );
    assert_eq!(
        collection.ignored_files,
        vec![vize_shared_lib::String::from(pattern)]
    );

    let glob = src.join("*.vue").display().to_string();
    let collection = collect_lint_file_collection(&[glob.clone().into()], ignore_set.as_ref());
    assert_eq!(
        collection.unmatched_patterns,
        vec![vize_shared_lib::String::from(glob)]
    );
    assert!(collection.ignored_files.is_empty());
}
