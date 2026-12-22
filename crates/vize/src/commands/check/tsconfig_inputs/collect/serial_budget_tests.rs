//! A walk that hands directories past its serial budget to the parallel
//! walker selects exactly the files one uninterrupted walk selects.

use std::path::{Path, PathBuf};

use vize_l0::cstr;

use super::super::spec::{FileCollectionOptions, GlobSpec, InputSelection};
use super::collect_with_serial_budget;

fn tree() -> PathBuf {
    static NEXT: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
    let id = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let root =
        std::env::temp_dir().join(cstr!("vize-serial-budget-{}-{id}", std::process::id()).as_str());
    assert!(!root.exists());
    let write = |relative: &str, text: &str| {
        let path = root.join(relative);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    };
    // Ignore files at the root and deep inside a directory that a small
    // budget defers, so both phases must apply inherited and own rules.
    write(".ignore", "generated-*/\n");
    for group in 0..3 {
        for leaf in 0..30 {
            let dir = cstr!("src/g{group}/d{leaf}");
            write(&cstr!("{dir}/a.ts"), "export const a = 1;\n");
            write(&cstr!("{dir}/b.d.ts"), "export declare const b: number;\n");
            write(&cstr!("{dir}/c.vue"), "<template><p /></template>\n");
            write(&cstr!("{dir}/generated-{leaf}/x.ts"), "export {};\n");
            write(&cstr!("{dir}/.hidden/y.ts"), "export {};\n");
            write(&cstr!("{dir}/node_modules/pkg/z.d.ts"), "export {};\n");
        }
        write(&cstr!("src/g{group}/.ignore"), "d1*/\n");
    }
    std::fs::canonicalize(root).unwrap()
}

fn collect(root: &Path, selection: InputSelection, respect: bool, budget: usize) -> Vec<PathBuf> {
    let includes = [GlobSpec::include(root, "src/**/*").unwrap()];
    let options = FileCollectionOptions {
        respect_ignore_files: respect,
        include_hidden: false,
        include_hidden_declarations: false,
        include_js: false,
        include_jsx: false,
        selection,
    };
    collect_with_serial_budget(root, &includes, &[], options, budget)
}

/// The files one walk selects, spelled out: hidden and package directories
/// never, ignored directories only when ignore files are not respected.
fn expected(root: &Path, selection: InputSelection, respect: bool) -> Vec<PathBuf> {
    let mut files = Vec::new();
    for group in 0..3 {
        for leaf in 0..30 {
            // `src/g*/.ignore` ignores `d1*/`: d1 and d10..d19.
            if respect && (leaf == 1 || (10..20).contains(&leaf)) {
                continue;
            }
            let dir = root.join(cstr!("src/g{group}/d{leaf}").as_str());
            files.push(dir.join("b.d.ts"));
            if selection == InputSelection::All {
                files.push(dir.join("a.ts"));
                files.push(dir.join("c.vue"));
                if !respect {
                    files.push(dir.join(cstr!("generated-{leaf}/x.ts").as_str()));
                }
            }
        }
    }
    files.sort();
    files
}

#[test]
fn every_budget_selects_the_files_of_one_uninterrupted_walk() {
    let root = tree();
    for respect in [true, false] {
        for selection in [InputSelection::All, InputSelection::Declarations] {
            let whole = collect(&root, selection, respect, usize::MAX);
            assert_eq!(whole, expected(&root, selection, respect));
            for budget in [0, 1, 3, 31, 64] {
                assert_eq!(
                    collect(&root, selection, respect, budget),
                    whole,
                    "budget {budget}, ignore files respected: {respect}, {selection:?}"
                );
            }
        }
        // A serial walk stops at its first input; parallel workers may each
        // report one before they observe the stop.
        assert_eq!(
            collect(&root, InputSelection::Any, respect, usize::MAX).len(),
            1
        );
        assert!(!collect(&root, InputSelection::Any, respect, 0).is_empty());
    }
    std::fs::remove_dir_all(root).unwrap();
}
