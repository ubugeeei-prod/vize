#![expect(clippy::disallowed_macros, reason = "fixtures use std strings")]
#![expect(clippy::disallowed_methods, reason = "fixtures use std strings")]

use super::{BuildInput, classify_input, collect_files, contains_glob_metacharacter};
use std::{
    fs,
    path::{Path, PathBuf},
};
use vize_shared_lib::ToCompactString;

#[test]
fn build_never_selects_git_metadata() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let source = root.join("src/App.vue");
    let metadata = root.join(".git/worktrees/cache/App.vue");
    for file in [&source, &metadata] {
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, "<template><div/>").unwrap();
    }
    for input in [
        root.display().to_string(),
        root.join("**/*.vue").display().to_string(),
    ] {
        assert_eq!(collect_files(&[input]).unwrap().files, vec![source.clone()]);
    }
    for input in [
        metadata.display().to_string(),
        root.join(".git").display().to_string(),
        root.join("**/.git/**/*.vue").display().to_string(),
    ] {
        assert!(collect_files(&[input]).unwrap().files.is_empty());
    }
}

#[test]
fn collect_files_ignores_vue_extension_directories() {
    let root = unique_case_dir("build-vue-extension-directories");
    let src = root.join("src");
    let component_dir = src.join("Directory.vue");
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(&component_dir).unwrap();
    fs::write(src.join("App.vue"), "<template><div /></template>").unwrap();
    fs::write(
        component_dir.join("Nested.vue"),
        "<template><div /></template>",
    )
    .unwrap();

    let collected = collect_files(&[root.display().to_string()]).unwrap();
    let _ = fs::remove_dir_all(&root);

    let mut expected = vec![component_dir.join("Nested.vue"), src.join("App.vue")];
    expected.sort();
    assert_eq!(collected.files, expected);
    assert_eq!(collected.roots, vec![root]);
}

#[test]
fn collect_files_keeps_direct_vue_file_patterns() {
    let root = unique_case_dir("build-direct-vue-file");
    let src = root.join("src");
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(&src).unwrap();
    let app = src.join("App.vue");
    fs::write(&app, "<template><div /></template>").unwrap();
    fs::write(src.join("Sibling.vue"), "<template><div /></template>").unwrap();

    let collected = collect_files(&[app.display().to_string()]).unwrap();
    let _ = fs::remove_dir_all(&root);

    assert_eq!(collected.files, vec![app]);
    assert_eq!(collected.roots, vec![src]);
}

#[test]
fn collect_files_keeps_empty_searched_roots() {
    let root = unique_case_dir("build-empty-searched-root");
    let alpha = root.join("packages/alpha/src");
    let beta = root.join("packages/beta/src");
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(&alpha).unwrap();
    fs::create_dir_all(&beta).unwrap();
    let app = alpha.join("App.vue");
    fs::write(&app, "<template><div /></template>").unwrap();

    let collected = collect_files(&[
        alpha.to_string_lossy().into_owned(),
        beta.to_string_lossy().into_owned(),
    ])
    .unwrap();
    let _ = fs::remove_dir_all(&root);

    assert_eq!(collected.files, vec![app]);
    assert_eq!(collected.roots, vec![alpha, beta]);
}

#[test]
fn collect_files_rejects_missing_literals_but_accepts_empty_globs() {
    let root = unique_case_dir("build-missing-literal");
    let missing_literal = root.join("Missing.vue").display().to_string();
    let error = collect_files(std::slice::from_ref(&missing_literal)).unwrap_err();

    assert_eq!(
        error.to_string(),
        format!("Build input does not exist: {missing_literal}")
    );

    let empty_glob = root.join("missing/**/*.vue").display().to_string();
    assert!(
        collect_files(std::slice::from_ref(&empty_glob))
            .unwrap()
            .files
            .is_empty()
    );
}

#[test]
fn collect_files_rejects_non_vue_files_before_collecting_roots() {
    let root = unique_case_dir("build-non-vue-literal");
    let app = root.join("src/App.vue");
    let readme = root.join("README.md");
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(app.parent().unwrap()).unwrap();
    fs::write(&app, "<template><div /></template>").unwrap();
    fs::write(&readme, "not an SFC").unwrap();
    let inputs = [app.display().to_string(), readme.display().to_string()];

    let error = collect_files(&inputs).unwrap_err();
    let _ = fs::remove_dir_all(&root);

    assert_eq!(
        error.to_string(),
        format!(
            "Build input is not a .vue or .tsrx file: {}",
            readme.display()
        )
    );
}

#[test]
fn collect_files_accepts_backslash_pattern_separators() {
    let root = unique_case_dir("build-backslash-glob");
    let app = root.join("src/App.vue");
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(app.parent().unwrap()).unwrap();
    fs::write(&app, "<template><div /></template>").unwrap();
    let pattern = root.join("src/*.vue").to_string_lossy().replace('/', "\\");

    let collected = collect_files(&[pattern]).unwrap();
    let _ = fs::remove_dir_all(&root);

    assert_eq!(collected.files, vec![app]);
}

#[test]
fn recursive_globs_include_dot_directories() {
    let root = unique_case_dir("build-dot-directory-glob");
    let docs = root.join("docs/.vitepress/components");
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(&docs).unwrap();
    let download_page = docs.join("DownloadPage.vue");
    fs::write(&download_page, "<template><div /></template>").unwrap();

    let collected = collect_files(&[root.join("**/*.vue").display().to_string()]).unwrap();
    let _ = fs::remove_dir_all(&root);

    assert_eq!(collected.files, vec![download_page]);
}

#[test]
fn existing_paths_with_metacharacters_remain_literals() {
    let root = unique_case_dir("build-literal-metacharacter");
    let file = root.join("Component[old].vue");
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(&root).unwrap();
    fs::write(&file, "<template><div /></template>").unwrap();

    assert!(matches!(
        classify_input(file.to_str().unwrap()).unwrap(),
        BuildInput::File(path) if path == file
    ));
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn classifies_windows_separators_and_glob_metacharacters_portably() {
    let pattern = r"C:\workspace\src\**\*.vue";
    let BuildInput::Glob(classified) = classify_input(pattern).unwrap() else {
        panic!("Windows-style glob should be classified as a glob");
    };

    let expected_root = if cfg!(windows) {
        r"C:\workspace\src\"
    } else {
        "C:/workspace/src/"
    };
    assert_eq!(classified.root().to_string_lossy(), expected_root);
    assert!(contains_glob_metacharacter(r"src\?.vue"));
    assert!(contains_glob_metacharacter(r"src\[AB].vue"));
    assert!(!contains_glob_metacharacter(r"C:\workspace\src\App.vue"));
    assert!(classified.matches(Path::new(r"C:\workspace\src\App.vue")));
}

fn unique_case_dir(name: &str) -> PathBuf {
    static NEXT_CASE_ID: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
    let case_id = NEXT_CASE_ID.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("target")
        .join("vize-tests")
        .join(format!(
            "{}-{}-{}",
            name,
            std::process::id(),
            case_id.to_compact_string()
        ))
}

#[test]
fn collect_files_selects_sfcs_and_tsrx_modules_by_file_kind() {
    let dir = tempfile::tempdir().unwrap();
    for name in [
        "App.vue",
        "Counter.tsrx",
        "main.ts",
        "View.tsx",
        "README.md",
    ] {
        std::fs::write(dir.path().join(name), "").unwrap();
    }
    let collected = collect_files(&[dir.path().display().to_string()]).unwrap();
    assert_eq!(
        collected.files,
        vec![dir.path().join("App.vue"), dir.path().join("Counter.tsrx")]
    );
}
