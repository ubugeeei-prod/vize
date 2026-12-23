//! Every selection read from a shared include-root walk returns what the
//! selection's own walk returns, whichever reader walks first.
#![expect(clippy::unwrap_used, reason = "fixture assertions panic")]

use std::path::{Path, PathBuf};

use vize_l0::FxHashSet;

use super::super::spec::{InputSelection, ProgramInputOptions};
use super::super::{TsconfigInputCache, collect_default_check_files_for_tsconfig};
use super::ProgramInputWalk;

const SELECTIONS: [InputSelection; 4] = [
    InputSelection::All,
    InputSelection::Declarations,
    InputSelection::DeclarationsNotingAny,
    InputSelection::Any,
];

fn tree(files: &[(&str, &str)]) -> (tempfile::TempDir, PathBuf) {
    let directory = tempfile::tempdir().unwrap();
    let root = std::fs::canonicalize(directory.path()).unwrap();
    for (relative, content) in files {
        let path = root.join(relative);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, content).unwrap();
    }
    (directory, root)
}

/// One program's inputs under `selection`: the files and whether the walk
/// noted an input.
fn collect(
    root: &Path,
    config: &Path,
    selection: InputSelection,
    include_hidden_tsconfig_roots: bool,
    include_walk: Option<&ProgramInputWalk>,
) -> (Vec<PathBuf>, bool) {
    let mut cache = TsconfigInputCache::default();
    let config = cache.project_root_path(config);
    let mut files = Vec::new();
    let noted = collect_default_check_files_for_tsconfig(
        root,
        &config,
        ProgramInputOptions {
            include_hidden_tsconfig_roots,
            include_jsx: false,
            selection,
            include_walk,
        },
        &mut cache,
        &mut files,
        &mut FxHashSet::default(),
    );
    (files, noted)
}

/// Assert that every selection of `config`'s program reads the same from a
/// shared walk as from its own, cold or after another selection walked.
fn assert_shared_reads_match(root: &Path, config: &Path) {
    for include_hidden_tsconfig_roots in [false, true] {
        for selection in SELECTIONS {
            let own = collect(root, config, selection, include_hidden_tsconfig_roots, None);
            for first in SELECTIONS {
                let include_walk = ProgramInputWalk::default();
                collect(
                    root,
                    config,
                    first,
                    !include_hidden_tsconfig_roots,
                    Some(&include_walk),
                );
                let shared = collect(
                    root,
                    config,
                    selection,
                    include_hidden_tsconfig_roots,
                    Some(&include_walk),
                );
                match selection {
                    // `Any` answers only whether the program selects an input.
                    InputSelection::Any => assert_eq!(
                        (shared.0.is_empty(), shared.1),
                        (own.0.is_empty(), own.1),
                        "{selection:?} after {first:?}"
                    ),
                    _ => assert_eq!(shared, own, "{selection:?} after {first:?}"),
                }
            }
        }
    }
}

#[test]
fn declarations_and_inputs_read_from_one_walk() {
    let (_directory, root) = tree(&[
        ("src/App.vue", "<template><div /></template>\n"),
        ("src/main.ts", "export {};\n"),
        ("src/env.d.ts", "export {};\n"),
        ("src/nested/types.d.mts", "export {};\n"),
        ("src/nested/Child.vue", "<template><div /></template>\n"),
        ("src/excluded/skip.d.ts", "export {};\n"),
        ("src/.hidden/inside.d.ts", "export {};\n"),
        ("src/node_modules/pkg/index.d.ts", "export {};\n"),
        ("shared/outside.d.ts", "export {};\n"),
        ("shared/Outside.vue", "<template><div /></template>\n"),
        (
            "app/tsconfig.json",
            r#"{"include":["../src","../shared","../src/.hidden"],"exclude":["../src/excluded"]}"#,
        ),
    ]);
    assert_shared_reads_match(&root.join("app"), &root.join("app/tsconfig.json"));
}

#[test]
fn a_program_without_declarations_or_inputs_reads_empty() {
    let (_directory, root) = tree(&[
        ("only/env.d.ts", "export {};\n"),
        ("tsconfig.json", r#"{"include":["src"]}"#),
    ]);
    assert_shared_reads_match(&root, &root.join("tsconfig.json"));
    let (_directory, root) = tree(&[
        ("src/main.ts", "export {};\n"),
        ("tsconfig.json", r#"{"include":["src"]}"#),
    ]);
    assert_shared_reads_match(&root, &root.join("tsconfig.json"));
}

#[test]
fn another_program_walks_on_its_own() {
    let (_directory, root) = tree(&[
        ("a/src/env.d.ts", "export {};\n"),
        ("a/tsconfig.json", r#"{"include":["src"]}"#),
        ("b/src/main.ts", "export {};\n"),
        ("b/src/other.d.ts", "export {};\n"),
        ("b/tsconfig.json", r#"{"include":["src"]}"#),
    ]);
    let include_walk = ProgramInputWalk::default();
    let a = root.join("a");
    let b = root.join("b");
    let listed = collect(
        &a,
        &a.join("tsconfig.json"),
        InputSelection::All,
        false,
        Some(&include_walk),
    );
    assert_eq!(listed.0, vec![a.join("src/env.d.ts")]);
    let shared = collect(
        &b,
        &b.join("tsconfig.json"),
        InputSelection::Declarations,
        true,
        Some(&include_walk),
    );
    assert_eq!(
        shared,
        collect(
            &b,
            &b.join("tsconfig.json"),
            InputSelection::Declarations,
            true,
            None
        )
    );
    assert_eq!(shared.0, vec![b.join("src/other.d.ts")]);
}

#[test]
fn ordinary_prefetch_and_ambient_requests_reuse_the_same_listing() {
    let (_directory, root) = tree(&[
        ("src/main.ts", "export {};"),
        ("src/env.d.ts", "export {};"),
        ("tsconfig.json", r#"{"include":["src"]}"#),
    ]);
    let config = root.join("tsconfig.json");
    let walk = ProgramInputWalk::default();
    let (inputs, _) = collect(&root, &config, InputSelection::All, false, Some(&walk));
    assert_eq!(inputs.len(), 2);
    // A second physical walk would see this addition; a reader of the shared
    // snapshot must not.
    std::fs::write(root.join("src/new.d.ts"), "export {};").unwrap();
    let (declarations, _) = collect(
        &root,
        &config,
        InputSelection::Declarations,
        true,
        Some(&walk),
    );
    assert_eq!(declarations, [root.join("src/env.d.ts")]);
}
