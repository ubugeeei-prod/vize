//! A declarations walk that notes inputs returns the plain declarations walk's
//! files, and notes an input only where an `Any` walk finds one.

use std::path::Path;

use super::super::spec::{FileCollectionOptions, GlobSpec, InputSelection};
use super::walk;

fn options(selection: InputSelection) -> FileCollectionOptions {
    FileCollectionOptions {
        respect_ignore_files: false,
        include_hidden: false,
        include_hidden_declarations: false,
        include_js: false,
        include_jsx: false,
        selection,
    }
}

/// `(declarations, noted)` of the noting walk, checked against the plain
/// declarations and `Any` walks of the same tree at every serial budget.
fn noting(root: &Path, excludes: &[&str]) -> (usize, bool) {
    let includes = [GlobSpec::include(root, "src").unwrap()];
    let excludes = excludes
        .iter()
        .map(|exclude| GlobSpec::exclude(root, exclude).unwrap())
        .collect::<Vec<_>>();
    let mut answers = Vec::new();
    for budget in [1, 2, 64] {
        let run = |selection| walk(root, &includes, &excludes, options(selection), budget);
        let (declarations, noted, _) = run(InputSelection::DeclarationsNotingAny);
        assert_eq!(declarations, run(InputSelection::Declarations).0);
        let any = !run(InputSelection::Any).0.is_empty();
        // A note is proof; only its absence leaves the question open.
        assert!(!noted || any, "budget {budget}");
        answers.push((declarations.len(), noted));
    }
    answers.dedup();
    assert_eq!(answers.len(), 1, "{answers:?}");
    answers[0]
}

fn tree(files: &[&str]) -> tempfile::TempDir {
    let directory = tempfile::tempdir().unwrap();
    for relative in files {
        let path = directory.path().join(relative);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, "export {};\n").unwrap();
    }
    directory
}

#[test]
fn an_ordinary_input_is_noted_beside_the_declarations() {
    let directory = tree(&["src/a/App.vue", "src/a/b/main.ts", "src/env.d.ts"]);
    let root = std::fs::canonicalize(directory.path()).unwrap();
    assert_eq!(noting(&root, &[]), (1, true));
}

#[test]
fn an_input_only_the_deferred_walk_reaches_is_noted() {
    let directory = tree(&["src/a/b/c/d/e/main.ts", "src/README.md"]);
    let root = std::fs::canonicalize(directory.path()).unwrap();
    assert_eq!(noting(&root, &[]), (0, true));
}

#[test]
fn files_that_are_not_inputs_are_never_noted() {
    let directory = tree(&[
        "src/README.md",
        "src/node_modules/pkg/index.ts",
        "src/.hidden/a.ts",
        "src/gen/excluded.ts",
    ]);
    let root = std::fs::canonicalize(directory.path()).unwrap();
    assert_eq!(noting(&root, &["src/gen"]), (0, false));
}
